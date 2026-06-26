# Known Issues

Honest list of what's broken, flaky, unfinished, or unverified at this point.

## Verified so far (real run, not just static review)

The app has been installed (non-Docker, into a venv) and actually run against a real Postgres
instance (Neon) and the real `stera-sdk` package. Confirmed working end-to-end: signup, login,
auth-gating (401 with no/bad token, 404 once authed), duplicate-signup rejection, bad-password
rejection, directory scan, and the invalid-file path (a garbage `.mcap` was correctly caught and
marked `invalid` with the real `InvalidMagic` exception text, and `POST /process` correctly
refused to queue it with a 400). Two real bugs were caught and fixed this way (see below) that
static review alone hadn't surfaced.

**Update: the pipeline has now been run against real downloaded recordings** (3 sessions from
the provided Drive folder, 1.2s/12s/2.2s each — see "Real pipeline run" below for what that
surfaced. The Docker path (`docker-compose up`) is still untested end-to-end (no Docker available
in the environment this was authored in).

## Real pipeline run against the actual provided recordings

Downloaded the 3 sessions from the Drive folder and ran the full pipeline (scan → process →
poll → result) end-to-end. Findings, in the order they were hit:

- **Real recordings are nested one-per-session-subfolder** (`<dir>/session_x/recording.mcap`,
  alongside a `metadata.json` and `thumbnail.jpg` per session), not flat `.mcap` files directly
  in the configured directory as originally assumed. `scanning.py` originally did
  `glob("*.mcap")` and would have found **zero** recordings against the real dataset — fixed to
  `glob("**/*.mcap")`. This is exactly the kind of thing §5 says to find by actually looking at
  the data rather than assuming.
- **All 3 provided recordings are short** (1.2s/16 frames, 12s/99 frames, 2.2s/32 frames) — none
  remotely approaches the spec's "well over an hour at full frame rate" description. The §5.2
  large-recording/memory-pressure scenario could not be directly observed against this dataset;
  the generator-based, non-materializing design in `pipeline.py` is still the right call (and
  matches what the SDK's own `frames()`/`rgb_frames()` are built for), just not stress-tested
  against an actually huge file here.
- **The SDK does not raise when `ffmpeg` is missing from `PATH`.** Found by actually running
  without ffmpeg installed: `add_rgb_frame` logs `WARNING: ffmpeg not on PATH; frame dropped`
  for every single frame, and `session.export()` silently lists `rgb.mp4` under `"skipped"` in
  its manifest instead of raising. Without a guard, the job would complete as `done` with a
  fully populated episode (HDF5 annotations, mesh, thumbnail, QC report, health score 99/100)
  and **no video at all** — silently violating spec §3.4 ("show... the exported video"). Fixed:
  `run_pipeline` now checks `shutil.which("ffmpeg")` up front and fails the job immediately and
  specifically if it's missing, rather than spending a full pipeline run (which is not fast —
  see next point) on an episode that can never have a watchable result.
- **`Evaluate.compute()` took ~50 seconds on a 16-frame, 1.2-second clip** — almost entirely
  CPU-bound (one worker process pegged near 100% CPU, ~7.5GB RSS, for the whole duration). Likely
  mediapipe/model-loading overhead rather than genuine per-frame cost, but not yet root-caused;
  worth profiling if jobs need to feel faster for tiny recordings.
- **A real off-by-one in the SDK's own evaluation logging**: `stera.eval.metrics` logged
  `"Sampling 17/16 depth frames for stats"` on a recording with exactly 16 depth frames — sampling
  more frames than exist. Cosmetic (didn't crash or visibly corrupt the result; health score came
  out as a plausible 99/100), but a concrete example of the alpha-SDK surprises §5.4 warns about,
  found by reading worker logs rather than assumed.
- **A backend worker process didn't die from `SIGTERM`** (`pkill`) while at ~95% CPU inside
  `Evaluate.compute()` — needed `SIGKILL` to actually free port 8000 on restart. Likely a
  native-extension (numpy/scipy/mediapipe) call holding the GIL through Python's signal-check
  points rather than a bug in this codebase, but worth knowing: a graceful shutdown signal sent
  to this server while a job is mid-`compute()` may not stop it promptly.
- **`ffmpeg` itself isn't installed in this environment either** (no sudo available to the
  agent). Worked around with `imageio-ffmpeg` (a pip package that ships a static ffmpeg binary)
  symlinked onto the venv's `PATH` — good enough to actually exercise the export path for real,
  but worth knowing the Docker image (which installs ffmpeg via `apt-get`) has never been built
  in this environment and so hasn't hit whatever differences a real `apt` ffmpeg build might have
  versus the static one used here.
- **All 3 recordings reprocessed with `ffmpeg` available; all completed `done` with a real
  `rgb.mp4` in the manifest** (previously `skipped`). Pulled and visually inspected frames from
  all 3 exported videos directly (via `ffmpeg`, not just trusting file existence).
  **Important honest gap: none of the 3 real provided recordings contain a visible human face in
  any sampled frame** — they're all egocentric warehouse footage of someone looking down at boxes
  (their own hands/legs/feet and one other person's legs/feet are visible, but no faces). This
  means the face-blur path was exercised (it ran on every frame, on every recording, without
  error) but could **not be visually confirmed to actually obscure a face**, since none of the
  available data has one in frame. The code-level guarantee (mandatory call, no skip path, no
  swallowing `except`, fails the job loudly on a blur error) still holds, but "I watched it blur a
  real face" is not something this dataset let me prove.

## Bugs found and fixed while verifying

- **`passlib[bcrypt]` is broken with modern `bcrypt` (≥4.1).** `pip install -e .` pulled
  `bcrypt==5.0.0`, and passlib 1.7.4's own backend self-test crashes against it
  (`ValueError: password cannot be longer than 72 bytes...` — a long-standing known
  passlib/bcrypt incompatibility). Fixed by pinning `bcrypt<4.1` in `pyproject.toml`.
- **`pydantic.EmailStr` needs the `email-validator` extra**, which wasn't declared — importing
  `app.schemas` crashed with `ImportError: email-validator is not installed`. Fixed via
  `pydantic[email]` in `pyproject.toml`.
- **`stera-sdk[all]` pulls in PyTorch (~530MB) as a transitive dependency of `batch-face`
  (retinaface backend)** — a much heavier install than the README implies. Worth knowing before
  building a slim Docker image; might be worth installing only the `mediapipe` extra instead of
  `all` if retinaface/egoblur backends and mesh refinement are never actually used.
- **`RECORDINGS_DIR`/`EPISODES_DIR` defaults (`/data/...`) are container paths** — running
  without Docker on a normal dev machine, the app can't create `/data` (permission denied).
  Not a code bug, but the README's "without Docker" instructions now call this out explicitly:
  point those env vars at a writable local directory instead.

## Frontend: verified so far

`npm run build` is clean (zero TypeScript errors). Ran the Next.js dev server against the live
backend: `/login` and `/signup` render and submit correctly, CORS preflight from
`localhost:3000` to `localhost:8000` succeeds, and the `?token=` query-param auth fallback used
by the video `<video src>` and report `<a href>` tags was independently verified against the API
(valid token via query param reaches route logic, missing/garbage token correctly 401s).

**Not yet verified:** actual video playback / report viewing against a real processed episode —
no recording has gone through the pipeline yet, so the detail page's video player and report
link have never rendered real content, only the "no episode yet" / progress-bar states. No visual
screenshot was taken (no browser/screenshot tool available in the authoring environment) —
worth a manual look once recordings are processed.

## Known gaps / deliberate shortcuts

- **Stuck "queued" job if the worker process can't open a DB connection.** `run_pipeline` can't write a `failed` status without a DB session in the first place; if Postgres is unreachable at the moment a job starts, the job silently stays `queued` forever (logged to stderr, but no UI-visible signal). A real fix would add a job heartbeat/timeout watchdog — out of scope here.
- **No DB migrations.** `Base.metadata.create_all()` runs at startup instead of Alembic. Fine for a take-home, not for schema evolution in production.
- **Depth-heavy recordings can still spike memory.** `MCAPReader.frames()` (verified from SDK source) preloads *all* depth frames into an in-memory dict before yielding anything, even though RGB itself streams lazily. For a long recording with a depth stream this means memory scales with depth-frame count regardless of how the caller iterates — there's no way to avoid this without writing a custom sync path instead of using `frames()`. Documented, not fixed (see DECISIONS.md "what I'd do with another day").
- **Hand tracking / mesh refinement are not wired in at all.** Off by default per the spec ("optional, your call") — `HandTracker`/`MeshRefiner` are not called anywhere yet.
- **`check_format=True` is intentionally never used as the validity gate** — see DECISIONS.md for why; topic-presence inspection is used instead. This means a truly malformed recording with the *right* topic names but garbage data inside would not be caught by this layer; it would only surface when the SDK itself throws during `frames()`/`export()`, which is caught and turned into a failed job, but the failure reason in that case is just whatever exception text the SDK raised.
- **No rate limiting / lockout on `/auth/login`.** Acceptable for this scope (spec explicitly says no production auth needed), called out so it isn't mistaken for an oversight.
- **CORS is hardcoded to `http://localhost:3000`** in `main.py`. Will need to become an env var before any non-localhost deploy (e.g. Vercel frontend + GCP backend).
- **JWT in `localStorage`, readable by any script on the page (XSS risk)**, and the same token
  can appear in a URL (`?token=`) for the video/report tags — meaning it can land in server
  access logs or browser history. Accepted at this scope (spec: no production auth required);
  would need short-lived signed URLs (separate from the login JWT) instead, for production.
- **No logout-everywhere / token revocation.** A JWT is valid until it expires (24h); there's no
  server-side session to invalidate on logout — "sign out" only clears the local token.
