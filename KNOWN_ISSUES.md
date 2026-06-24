# Known Issues

Honest list of what's broken, flaky, unfinished, or unverified at this point. Backend-only so far — frontend is intentionally deferred (see DECISIONS.md).

## Verified so far (real run, not just static review)

The app has been installed (non-Docker, into a venv) and actually run against a real Postgres
instance (Neon) and the real `stera-sdk` package. Confirmed working end-to-end: signup, login,
auth-gating (401 with no/bad token, 404 once authed), duplicate-signup rejection, bad-password
rejection, directory scan, and the invalid-file path (a garbage `.mcap` was correctly caught and
marked `invalid` with the real `InvalidMagic` exception text, and `POST /process` correctly
refused to queue it with a 400). Two real bugs were caught and fixed this way (see below) that
static review alone hadn't surfaced.

**Not yet verified:** the actual processing pipeline (sync → blur → export → evaluate) against
real `.mcap` recordings — no recordings have been downloaded yet, so the §5.1 degraded-mode logic
(missing depth/pose) and the full SDK call chain (`FaceBlurrer`, `session.export()`,
`Evaluate.compute()/export()`) are grounded in reading SDK source, not yet in a real run. The
Docker path (`docker-compose up`) is also still untested end-to-end (no Docker available in the
environment this was authored in).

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

## Known gaps / deliberate shortcuts

- **Stuck "queued" job if the worker process can't open a DB connection.** `run_pipeline` can't write a `failed` status without a DB session in the first place; if Postgres is unreachable at the moment a job starts, the job silently stays `queued` forever (logged to stderr, but no UI-visible signal). A real fix would add a job heartbeat/timeout watchdog — out of scope here.
- **No DB migrations.** `Base.metadata.create_all()` runs at startup instead of Alembic. Fine for a take-home, not for schema evolution in production.
- **Depth-heavy recordings can still spike memory.** `MCAPReader.frames()` (verified from SDK source) preloads *all* depth frames into an in-memory dict before yielding anything, even though RGB itself streams lazily. For a long recording with a depth stream this means memory scales with depth-frame count regardless of how the caller iterates — there's no way to avoid this without writing a custom sync path instead of using `frames()`. Documented, not fixed (see DECISIONS.md "what I'd do with another day").
- **Hand tracking / mesh refinement are not wired in at all.** Off by default per the spec ("optional, your call") — `HandTracker`/`MeshRefiner` are not called anywhere yet.
- **`check_format=True` is intentionally never used as the validity gate** — see DECISIONS.md for why; topic-presence inspection is used instead. This means a truly malformed recording with the *right* topic names but garbage data inside would not be caught by this layer; it would only surface when the SDK itself throws during `frames()`/`export()`, which is caught and turned into a failed job, but the failure reason in that case is just whatever exception text the SDK raised.
- **No rate limiting / lockout on `/auth/login`.** Acceptable for this scope (spec explicitly says no production auth needed), called out so it isn't mistaken for an oversight.
- **CORS is hardcoded to `http://localhost:3000`** in `main.py`, anticipating the (not-yet-built) Next.js frontend. Will need to become configurable if deployed anywhere else.

## Frontend

Not started yet — by explicit instruction, this pass is backend-only. The plan still calls for Next.js + 3-5s polling of `GET /jobs/{id}`; nothing in the backend API shape should need to change to support it.
