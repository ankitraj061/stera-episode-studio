# Known Issues

Honest list of what's broken, flaky, unfinished, or unverified at this point. Backend-only so far — frontend is intentionally deferred (see DECISIONS.md).

## Unverified — could not run in this environment

- **The backend has not actually been booted or hit with real `.mcap` files yet.** This sandbox has no `pip`/network access, so dependencies (including `stera-sdk` itself) have never been installed here, and the app has never actually started. Verification so far is: `python -m py_compile` on every file (syntax only) and a manual line-by-line trace against the real `stera-sdk` source on GitHub for every SDK call used (`MCAPReader`, `MCAPRawReader.summary()`, `FaceBlurrer`, `Evaluate.compute()/export()`, `session.export()`). The Docker path (`docker-compose up`) is untested end-to-end for the same reason — needs to be run for real before trusting it.
- No real recordings have been downloaded/processed yet, so the §5 judgment-task handling (degraded mode on missing streams, invalid-file detection) is implemented against the documented SDK behavior, not yet confirmed against the actual provided dataset's quirks.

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
