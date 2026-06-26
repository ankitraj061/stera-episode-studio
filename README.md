# Stera Episode Studio

Full-stack app for the "Stera Episode Studio" take-home (see assignment spec for full context):
FastAPI backend + Next.js frontend.

## What's here

- `backend/` — FastAPI service: JWT auth, recording ingest/scan, async job processing via the
  `stera-sdk` pipeline (sync → blur faces → export → QC report), Postgres persistence.
- `frontend/` — Next.js (App Router) UI: auth pages, recordings list, recording detail page with
  live job-progress polling and a video/report viewer.
- `docker-compose.yml` — Postgres + backend + frontend, for cold-clone reproducibility.
- `DECISIONS.md` — architecture + design-journal, including the §5 judgment-task answers.
- `KNOWN_ISSUES.md` — honest list of what's verified vs. still unverified/unfinished.

## Running it (Docker — recommended)

```bash
cd MCAP
cp backend/.env.example backend/.env   # adjust JWT_SECRET etc. if you want
export HOST_RECORDINGS_DIR=/absolute/path/to/your/downloaded/mcap/folder
docker compose up --build
```

The frontend will be at `http://localhost:3000`, the backend at `http://localhost:8000`
(interactive docs at `/docs`). Postgres data and exported episodes persist in named Docker
volumes across restarts.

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

### Frontend, without Docker

Requires Node 18+.

```bash
cd frontend
npm install
cp .env.local.example .env.local   # NEXT_PUBLIC_API_URL, defaults to localhost:8000
npm run dev
```

Open `http://localhost:3000` — it'll redirect to `/login`. Sign up, then `/recordings` will let
you rescan the directory and process recordings; the detail page polls `GET /jobs/{id}` every
~4 seconds while a job is running and stops automatically once it's done or failed.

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

Backend: all 3 recordings from the provided Drive folder were downloaded and run through the
**full real pipeline** — scan → process → poll → result, end-to-end, with `ffmpeg` actually
available (via a static binary, since this environment had no `apt`/sudo access). All 3 completed
`done` with a real `rgb.mp4`, QC report, and health score; frames were pulled from each exported
video with `ffmpeg` and visually inspected. This surfaced and fixed two real bugs: the scanner
originally only looked for flat `.mcap` files (the real dataset nests one recording per session
subfolder), and the SDK silently drops every frame and skips the video instead of erroring when
`ffmpeg` is missing (now fails the job loudly instead). It also surfaced an honest gap: none of
the 3 real recordings contain a visible human face in any sampled frame, so the mandatory
face-blur path runs cleanly on every frame but was never visually confirmed against an actual
face. See `KNOWN_ISSUES.md` → "Real pipeline run" for the full account, including a genuine
off-by-one bug found in the SDK's own logging.

Frontend: builds clean (`next build`, zero type errors) and was run against the live backend —
login/signup pages render and submit correctly, CORS preflight from `localhost:3000` to
`localhost:8000` succeeds, and the `?token=` query-param fallback used by the video/report `<video>`
tag (browsers can't attach an `Authorization` header to a media `src`) was verified directly
against the API. The actual video-playback path hasn't been exercised against a real processed
episode yet, since no recording has made it through the pipeline. See `KNOWN_ISSUES.md` for the
full breakdown, including bugs caught and fixed by actually running this (a passlib/bcrypt
version incompatibility, a missing `email-validator` dependency).
