# Stera Episode Studio

Backend for the "Stera Episode Studio" take-home (see assignment spec for full context).
**This pass is backend-only** — the frontend (planned: Next.js) hasn't been started yet.

## What's here

- `backend/` — FastAPI service: JWT auth, recording ingest/scan, async job processing via the
  `stera-sdk` pipeline (sync → blur faces → export → QC report), Postgres persistence.
- `docker-compose.yml` — Postgres + backend, for cold-clone reproducibility.
- `DECISIONS.md` — architecture + design-journal, including the §5 judgment-task answers.
- `KNOWN_ISSUES.md` — honest list of what's unverified/unfinished, importantly including that
  this has **not yet been run end-to-end** (see below).

## Running it (Docker — recommended)

```bash
cd MCAP
cp backend/.env.example backend/.env   # adjust JWT_SECRET etc. if you want
export HOST_RECORDINGS_DIR=/absolute/path/to/your/downloaded/mcap/folder
docker compose up --build
```

The backend will be at `http://localhost:8000` (interactive docs at `/docs`). Postgres data and
exported episodes persist in named Docker volumes across restarts.

`HOST_RECORDINGS_DIR` should point at the folder you manually downloaded the `.mcap` files into
from the Drive link — it's mounted read-only into the backend container at `/data/recordings`.

## Running it (without Docker)

Requires Python 3.10+, `ffmpeg` on `PATH`, and a running Postgres instance.

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -e .
cp .env.example .env   # point DATABASE_URL/RECORDINGS_DIR at your setup
uvicorn app.main:app --reload
```

## Using the API

1. `POST /auth/signup` `{"email": ..., "password": ...}` → `{"access_token": ...}`.
   Send that token as `Authorization: Bearer <token>` on everything below.
2. `POST /recordings/scan` — scans `RECORDINGS_DIR` for `.mcap` files, records cheap metadata
   (duration, topic counts) for each, flags anything that fails to even open as `invalid`.
3. `GET /recordings` — list with status (`discovered` / `invalid` / `processed`).
4. `POST /recordings/{id}/process` — queues a processing job (409 if already processed, unless
   `?force=true`).
5. `GET /jobs/{id}` — **poll this every 3-5 seconds** while `status` is `queued`/`running`; stop
   once `done`/`failed`. Returns `{status, progress_pct, stage, error_message}`.
6. `GET /episodes/{id}/video`, `GET /episodes/{id}/report` — authenticated streaming of the
   exported (already face-blurred) video and the QC report, once the job is done.

## Status: not yet run

Be aware this codebase was written without the ability to install dependencies or run Python in
the authoring environment (no network/pip access there). It's been verified by syntax-checking
every file and by reading the actual `stera-sdk` source for every SDK call used — but it has
**not** been booted, hit with a real request, or run against the actual downloaded recordings
yet. Treat the first `docker compose up` + real `.mcap` files as the real test. See
`KNOWN_ISSUES.md` for specifics.
