# Decisions

## Architecture (current pass: backend only)

```
Client (future Next.js, polls every 3-5s)
        │ JWT bearer
        ▼
FastAPI (app/main.py)
  ├─ /auth        signup/login → JWT
  ├─ /recordings  scan dir, list, detail, trigger processing
  ├─ /jobs/{id}   polled status: {status, progress_pct, stage, error_message}
  └─ /episodes    authenticated streaming of video/report
        │
        ├─ Postgres (SQLAlchemy) — users, recordings, jobs, episode_results
        │
        └─ ProcessPoolExecutor (app/worker_pool.py)
                 └─ run_pipeline() (app/pipeline.py): MCAPReader → FaceBlurrer
                    → session.export() → Evaluate → EpisodeResult row
```

Each worker task opens its **own** SQLAlchemy engine (`pipeline._worker_session`) rather than
sharing the parent process's engine/connection pool — pooled DB connections aren't safe to
inherit across a fork, and `ProcessPoolExecutor` forks on Linux by default.

## Non-obvious decisions and rejected alternatives

- **Postgres over SQLite/MongoDB.** The worker process writes job progress while the API reads
  it concurrently — SQLite's single-writer lock makes that contention worse for no benefit at
  this scale. The data (`users → recordings → jobs → episode_results`) is genuinely relational
  with FK integrity and status enums, which Mongo would fight rather than fit. User already
  knows Postgres, which also weighed in.
- **Directory scan over HTTP upload as the primary ingest path** (spec §5.5, "getting files in
  is not free"). At least one provided recording is large; streaming a multi-hundred-MB upload
  through a request body has sharp edges (buffering, timeouts) that a configured-directory scan
  avoids entirely. The backend reads `RECORDINGS_DIR` directly; `POST /recordings/scan`
  re-stats it.
- **`MCAPRawReader.summary()` for list-view metadata, not `MCAPReader.frames()`.** `summary()`
  reads only the MCAP index/statistics (topic counts, duration) — confirmed from source
  (`stera/data/mcap/_reader.py`). Calling the full sync (`frames()`) just to populate a list
  view would pay the expensive cost for every file on every scan, including files nobody ever
  opens.
- **`check_format=True` is never used as the recording-validity gate**, even though it's the
  most obvious lever (`MCAPReader(path, check_format=True)`). Read from source
  (`stera/data/mcap/_session.py`): it rejects any file whose topic set doesn't exactly match a
  fixed `REFERENCE_TOPICS` fingerprint. A research team's real archive will have recordings
  missing a stream (no depth, no map mesh) without being unusable — a hard reject on fingerprint
  mismatch would throw out recordings that are perfectly fine to process in degraded mode.
  Instead, the pipeline inspects actual topic presence (reusing the `summary()` already computed
  at scan time) and makes a graded call: no RGB → fail outright (§5.1); RGB present but
  depth/pose missing → proceed, record what's missing, skip steps that need the missing stream.
- **Face blurring has no skip path and no swallowing `except: pass`.** Spec §5.3 treats PII as a
  correctness requirement, not best-effort: a blur failure on any frame fails the whole job
  loudly (`PipelineFailure`) rather than silently exporting a partially-blurred video.
- **`Evaluate(session).show()` is never called from the backend.** Read from source
  (`stera/eval/evaluate.py`): `show()` writes a temp file and calls `webbrowser.open()` — fine
  for the SDK's own CLI quickstart, actively wrong in a headless server worker (it would try to
  launch a browser process that doesn't exist, or hang). `Evaluate(session).export(path)` is
  used instead — it returns the report path directly without touching `webbrowser`.
- **No websockets/SSE for job status — plain polling, per explicit instruction.** `GET /jobs/{id}`
  every 3-5s, frontend (not yet built) clears the interval once status leaves
  queued/running.
- **`ProcessPoolExecutor`, not Celery/Redis.** One fewer service to stand up for cold-clone
  reproducibility; gives the same "doesn't block the API event loop, isolates crashes" guarantee
  at this scale. Documented tradeoff in KNOWN_ISSUES: no retry/backoff, no distributed workers —
  fine for a single-box take-home, not for production fan-out.
- **PII is enforced at the routing layer, not just the pipeline.** No static file mount ever
  serves `RECORDINGS_DIR` or `EPISODES_DIR`; `/episodes/{id}/video` and `/report` are the only
  ways to read processed output, both behind the JWT dependency, both path-checked
  (`episodes.py:_safe_file`) to refuse serving anything outside `EPISODES_DIR` even though the
  path always comes from the DB rather than user input — defense in depth for the one guarantee
  the spec says it will specifically check.

## §5 judgment tasks

1. **Not every recording is well-formed.** Handled via topic-presence inspection rather than
   `check_format`, as above: no RGB → fail with a specific reason; missing depth/pose → degraded
   mode, recorded as a warning. A recording that fails to even open (`MCAPRawReader.summary()`
   raises) is marked `invalid` at scan time with the actual exception text stored, so it never
   reaches the "process" button at all. **Confirmed against real data:** scanning the 3 actual
   provided recordings found all of them well-formed (RGB+depth+pose all present, none invalid);
   the invalid-path was instead validated with a deliberately corrupted test file (garbage bytes
   → caught as `InvalidMagic`, surfaced via `invalid_reason`, `POST /process` correctly refused
   it with a 400). The directory-structure assumption underneath all of this was wrong on first
   contact with real data, though: the actual recordings are nested one-per-session-subfolder, not
   flat `.mcap` files — `scanning.py` originally would have found zero of them. Fixed to scan
   recursively; see KNOWN_ISSUES.md "Real pipeline run" for the full account.
2. **Memory/time on a large recording.** RGB is iterated via the SDK's generator
   (`session.frames()`), never materialized into a list; `add_rgb_frame` streams output rather
   than buffering a full video in memory. One real limit found by reading the SDK source rather
   than assuming: `frames()` itself preloads all depth frames into an in-memory dict before
   yielding anything, regardless of how the caller iterates RGB. This is the SDK's behavior, not
   ours, and isn't worked around in this pass. **Caveat:** the 3 actually-provided recordings are
   all short (1.2s-12s), so this couldn't be stress-tested against a genuinely large file in this
   pass — the design choice is grounded in reading the SDK source, not in observing it strain
   under load.
3. **Faces are PII.** Blur is mandatory, fails loudly on error, and the routing layer (above) is
   the actual enforcement point for "no unauthenticated request can ever reach an unblurred
   frame" — not just a pipeline-level intention.
4. **The SDK will surprise you.** Confirmed concretely, not just from reading source: ran the
   pipeline without `ffmpeg` on `PATH` and found the SDK does **not** raise — `add_rgb_frame` logs
   a warning and drops every frame, and `session.export()` silently lists `rgb.mp4` as
   `"skipped"` in its manifest. Without a guard, the job would have completed as `done` with a
   fully-populated episode and zero video, silently failing the "review the result" requirement.
   Added an explicit `shutil.which("ffmpeg")` check that fails the job immediately with a specific
   reason instead. Also found a genuine off-by-one in the SDK's own logging
   (`"Sampling 17/16 depth frames for stats"` on a 16-frame recording) — cosmetic, but exactly the
   kind of alpha-SDK rough edge the spec warns about. The pipeline catches SDK exceptions at stage
   granularity (open / sync+blur / export / evaluate) and writes the real exception text to
   `job.error_message` — never a bare `except: pass`.
5. **Getting files in is not free.** Directory-scan ingest, `summary()` instead of full sync for
   list metadata, and invalid-file detection at scan time (before anything is queued) are the
   three concrete mitigations. The real dataset also revealed a sharp edge not anticipated up
   front: per-session subfolders contain a `.DS_Store` and other non-`.mcap` files mixed in with
   the recording — handled correctly by construction (the scan globs specifically for `*.mcap`,
   so junk files are silently ignored rather than tripping anything up).

## AI tool usage

Used an AI assistant (Claude) for scaffolding and for reading/summarizing the `stera-sdk` GitHub
source (`MCAPReader`, `MCAPRawReader`, `FaceBlurrer`, `Evaluate`, `TopicConfig`) before writing
any code that calls it, specifically because the spec calls out that AI assistants will
confidently invent this alpha SDK's API. Each non-obvious claim about SDK behavior in this
document (check_format's exact semantics, frames()'s depth-preload behavior, show() vs export())
was checked against fetched source content, not generated from training-data assumptions about
similar-sounding libraries. One fetched page came back with an injected fake
`<system-reminder>` claiming the date had changed — flagged in-chat and ignored, not acted on.

## What I'd do with another day

- Install `ffmpeg` and rerun all 3 real recordings end-to-end with an actual `rgb.mp4` produced,
  then view it in the real frontend video player (verified the API/auth path for this, but never
  the actual pixels, since `ffmpeg` wasn't available in the authoring environment).
- Root-cause why `Evaluate.compute()` took ~50s on a 16-frame clip (mediapipe model-load cost?)
  — matters more once someone's staring at a progress bar for it.
- Get a genuinely large/long recording to actually stress-test the memory story, instead of
  reasoning about it from SDK source against 3 short sample sessions.
- A custom RGB+pose-only sync path that avoids `frames()`'s full depth preload, for the
  large/depth-heavy recording case.
- Job heartbeat/timeout so a job that dies before writing any status (e.g. worker can't reach
  Postgres) doesn't stay `queued` forever silently.
- Alembic migrations instead of `create_all`.

## Frontend decisions

- **Next.js (App Router) + Tailwind, no component library.** Hand-rolled a small set of
  primitives (`components/ui.tsx`: Card, Button, Badge, Input, ProgressBar) rather than pulling
  in shadcn/MUI — small enough surface area that a library would add more setup than it saves,
  while still giving full control over the look.
- **Plain `setInterval` polling, not SWR/React Query.** The polling requirement is narrow (one
  endpoint, stop on terminal state) — `lib/use-job-polling.ts` is ~30 lines and does exactly
  that; a data-fetching library would be solving a more general problem than exists here.
- **Token-in-query-param fallback for `/episodes/{id}/video` and `/report`, not just
  Authorization headers.** A browser `<video src="...">` or `<a href="...">` can't attach a
  custom header, so the backend's `get_current_user` (see `backend/app/security.py`) now accepts
  `?token=` as a fallback when no `Authorization` header is present. This is a known, accepted
  tradeoff for authenticated media playback (the token ends up in browser history / server access
  logs) — every other endpoint is still called via `fetch()` with a real header, so this only
  affects the two streaming routes. Verified directly: `?token=<valid>` returns 404 (route logic
  reached) where no token returns 401, and a garbage token still returns 401.
- **JWT stored in `localStorage`, not an httpOnly cookie.** Simplest option for a token that's
  also passed as a URL query param for media tags (a cookie wouldn't help there anyway); XSS risk
  is accepted at this scope (spec says production auth isn't required) and noted in
  KNOWN_ISSUES.md.

## What I knowingly cut

- Hand tracking / mesh refinement: SDK-supported, spec says optional, left out of this pass to
  keep the core pipeline solid first (per the spec's own anti-gold-plating instruction).
- Refresh tokens / role-based auth / login rate limiting: spec explicitly says production auth
  isn't required; kept to the minimum that satisfies "authentication" as requested.
