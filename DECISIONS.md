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
   reaches the "process" button at all. **Caveat, stated plainly:** this reasoning is grounded in
   reading the actual SDK source, not yet in running it against the actual provided dataset — see
   "Status: not yet run" in `KNOWN_ISSUES.md`. The data-grounded confirmation (which specific
   files in the real set hit which path) is the next step once the files are downloaded.
2. **Memory/time on a large recording.** RGB is iterated via the SDK's generator
   (`session.frames()`), never materialized into a list; `add_rgb_frame` streams output rather
   than buffering a full video in memory. One real limit found by reading the SDK source rather
   than assuming: `frames()` itself preloads all depth frames into an in-memory dict before
   yielding anything, regardless of how the caller iterates RGB. This is the SDK's behavior, not
   ours, and isn't worked around in this pass — see KNOWN_ISSUES.md and "another day" below.
3. **Faces are PII.** Blur is mandatory, fails loudly on error, and the routing layer (above) is
   the actual enforcement point for "no unauthenticated request can ever reach an unblurred
   frame" — not just a pipeline-level intention.
4. **The SDK will surprise you.** `Evaluate.show()` opening a browser, and `frames()` preloading
   depth, are two concrete examples found by reading source rather than trusting the README.
   The pipeline catches SDK exceptions at stage granularity (open / sync+blur / export / evaluate)
   and writes the real exception text to `job.error_message` — never a bare `except: pass`.
5. **Getting files in is not free.** Directory-scan ingest, `summary()` instead of full sync for
   list metadata, and invalid-file detection at scan time (before anything is queued) are the
   three concrete mitigations — see above.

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

- Run this against the real downloaded recordings, fix whatever the §5.1/5.4 reasoning got wrong
  once it meets actual data.
- A custom RGB+pose-only sync path that avoids `frames()`'s full depth preload, for the
  large/depth-heavy recording case.
- Job heartbeat/timeout so a job that dies before writing any status (e.g. worker can't reach
  Postgres) doesn't stay `queued` forever silently.
- Build the Next.js frontend per the original plan (recordings list, detail page with 3-5s
  polling, video/report viewer).
- Alembic migrations instead of `create_all`.

## What I knowingly cut

- Hand tracking / mesh refinement: SDK-supported, spec says optional, left out of this pass to
  keep the core pipeline solid first (per the spec's own anti-gold-plating instruction).
- Refresh tokens / role-based auth / login rate limiting: spec explicitly says production auth
  isn't required; kept to the minimum that satisfies "authentication" as requested.
