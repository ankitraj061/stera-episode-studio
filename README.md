# Stera Episode Studio

Backend for the "Stera Episode Studio" take-home (see assignment spec for full context).
**This pass is backend-only** — the frontend (planned: Next.js) hasn't been started yet.

## What's here

- `backend/` — FastAPI service: JWT auth, recording ingest/scan, async job processing via the
  `stera-sdk` pipeline (sync → blur faces → export → QC report), Postgres persistence.
- `docker-compose.yml` — Postgres + backend, for cold-clone reproducibility.
- `DECISIONS.md` — architecture + design-journal, including the §5 judgment-task answers.
- `KNOWN_ISSUES.md` — honest list of what's verified vs. still unverified/unfinished.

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

Requires Python 3.10+ (and `python3-venv` on Debian/Ubuntu —
`sudo apt install python3.12-venv` if `python3 -m venv` fails with an ensurepip error),
`ffmpeg` on `PATH`, and a running Postgres instance (a hosted one like Neon works fine).

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install --upgrade pip
pip install -e .
cp .env.example .env
```

Edit `.env`: set `DATABASE_URL` to your Postgres instance, and — important if you're not using
Docker — point `RECORDINGS_DIR`/`EPISODES_DIR` at directories your user can actually write to.
The shipped defaults (`/data/recordings`, `/data/episodes`) are container paths; on a normal dev
machine you'll get `PermissionError: [Errno 13] Permission denied: '/data'` on first scan. e.g.:

```
RECORDINGS_DIR=/home/you/MCAP/recordings
EPISODES_DIR=/home/you/MCAP/episodes
```

Then:

```bash
uvicorn app.main:app --reload
```

Note `stera-sdk[all]` pulls in PyTorch as a transitive dependency (via the `batch-face`/
retinaface extra) — the install is ~1-2GB and will take a few minutes.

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

## Status

Auth, recording scan/list/detail, and the invalid-file path have been run for real against a
live Postgres instance and confirmed working (signup, login, auth-gating, scan, invalid-file
detection, process-rejection on invalid recordings). The processing pipeline itself
(sync/blur/export/evaluate) has not yet been run against real `.mcap` recordings — that's the
next thing to test once files are downloaded. See `KNOWN_ISSUES.md` for the full breakdown,
including two real bugs that were caught and fixed by actually running this (a passlib/bcrypt
version incompatibility, and a missing `email-validator` dependency).
