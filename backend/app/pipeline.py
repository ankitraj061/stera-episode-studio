"""The actual processing pipeline: sync -> blur faces -> export -> QC report.

Runs inside a worker process (see worker_pool.py), with its own DB engine.

Design notes (see DECISIONS.md for the full reasoning):

- We do NOT rely on MCAPReader(check_format=True) as the "is this recording
  usable" gate. check_format rejects on any deviation from a fixed reference
  topic fingerprint, and real recordings in a research team's archive commonly
  drop a stream (no depth, no map mesh) without being unusable. Instead we
  inspect actual topic presence (via the cheap MCAPRawReader.summary() already
  computed at scan time) and make a graded decision: no RGB -> fail outright
  (nothing to blur or export), RGB present but depth/pose missing -> proceed in
  degraded mode and record which streams were absent.

- Face blurring is mandatory and not wrapped in a swallowing try/except: a
  blur failure fails the job. PII correctness is a requirement, not a nice
  to have.

- MCAPReader.frames() streams RGB lazily, but its own implementation
  preloads ALL depth frames into an in-memory dict before yielding anything
  (verified by reading stera/data/mcap/_session.py — this is a real,
  alpha-SDK behavior, not an assumption). For recordings with a depth stream,
  memory therefore scales with depth-frame count regardless of how we iterate.
  We don't work around this for the core pipeline (correctness over
  reinventing the SDK's sync), but it's called out in KNOWN_ISSUES.md as a
  concrete risk on a long, depth-heavy recording, with a suggested mitigation
  (custom RGB+pose-only sync path) under "what I'd do with another day".
"""

import logging
import shutil
import traceback
from datetime import datetime
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from stera import Evaluate
from stera.data import MCAPRawReader, MCAPReader, TopicConfig
from stera.models import FaceBlurrer

from app.config import settings
from app.worker_pool import executor

logger = logging.getLogger("stera.pipeline")

PROGRESS_UPDATE_EVERY_N_FRAMES = 25


class PipelineFailure(Exception):
    """Raised for any condition that should fail the job with a clear reason."""


def _worker_session() -> Session:
    engine = create_engine(settings.database_url, pool_pre_ping=True)
    return sessionmaker(bind=engine)()


def _update_job(db: Session, job_id: str, **fields) -> None:
    from app.models import Job

    job = db.get(Job, job_id)
    if job is None:
        return
    for key, value in fields.items():
        setattr(job, key, value)
    db.commit()


def run_pipeline(job_id: str, recording_path: str) -> None:
    from app.models import EpisodeResult, Job, JobStatus, Recording, RecordingStatus

    try:
        db = _worker_session()
    except Exception:
        # Can't write a failure status without a DB session - this is the one
        # failure mode that leaves a job stuck at "queued" with no UI signal.
        # See KNOWN_ISSUES.md ("stuck queued job if the worker can't reach the DB").
        logger.exception("Job %s: could not open a DB session in worker process", job_id)
        return

    try:
        _update_job(db, job_id, status=JobStatus.running, started_at=datetime.utcnow(), stage="opening")

        job = db.get(Job, job_id)
        recording = db.get(Recording, job.recording_id) if job else None
        if job is None or recording is None:
            return

        # Verified by actually running this without ffmpeg installed: the SDK does NOT raise
        # for a missing ffmpeg. add_rgb_frame logs a warning and silently drops every frame, and
        # session.export() silently skips rgb.mp4 in its manifest - the job would otherwise
        # complete as "done" with no video at all. Exporting the video is a core requirement
        # (spec §3.2/§3.4), so fail fast and loudly here instead of wasting a full pipeline run
        # (sync+blur+evaluate can take real time even on a tiny clip) on an episode that can
        # never have a watchable result.
        if shutil.which("ffmpeg") is None:
            raise PipelineFailure(
                "ffmpeg is not on PATH - the SDK silently drops every RGB frame and skips "
                "rgb.mp4 without it (verified, not assumed). Install ffmpeg and reprocess."
            )

        path = Path(recording_path)
        if not path.exists():
            raise PipelineFailure(f"Recording file disappeared from disk: {path}")

        topics = TopicConfig()
        summary = MCAPRawReader(path).summary()
        topic_counts = summary.get("topics", {})

        has_rgb = topic_counts.get(topics.rgb, 0) > 0
        has_depth = topic_counts.get(topics.depth, 0) > 0
        has_pose = topic_counts.get(topics.camera_pose, 0) > 0

        if not has_rgb:
            raise PipelineFailure("No RGB stream present — nothing to blur or export.")

        missing = [name for name, present in (("depth", has_depth), ("pose", has_pose)) if not present]
        if missing:
            logger.warning("Recording %s missing streams %s; proceeding in degraded mode", path, missing)

        _update_job(db, job_id, stage="opening_session")
        session = MCAPReader(path, check_format=False)

        blurrer = FaceBlurrer(model="mediapipe")

        total_rgb_frames = topic_counts.get(topics.rgb, 0) or None
        _update_job(db, job_id, stage="processing_frames")

        frame_count = 0
        try:
            for frame in session.frames():
                try:
                    blurred = blurrer.blur(frame.rgb)
                except Exception as exc:  # face blurring must never be silently skipped
                    raise PipelineFailure(f"Face blurring failed on frame {frame.index}: {exc}") from exc

                session.add_rgb_frame(frame.index, blurred)
                frame_count += 1

                if frame_count % PROGRESS_UPDATE_EVERY_N_FRAMES == 0:
                    pct = (
                        min(95.0, 100.0 * frame_count / total_rgb_frames)
                        if total_rgb_frames
                        else min(95.0, frame_count / 10.0)
                    )
                    _update_job(db, job_id, progress_pct=pct)
        except PipelineFailure:
            raise
        except Exception as exc:
            raise PipelineFailure(f"SDK raised an unexpected error during frame sync/blur: {exc}") from exc

        if frame_count == 0:
            raise PipelineFailure("RGB topic was present but yielded zero frames.")

        _update_job(db, job_id, stage="exporting", progress_pct=96)
        episodes_dir = Path(settings.episodes_dir) / job_id
        manifest = session.export(str(episodes_dir))

        _update_job(db, job_id, stage="evaluating", progress_pct=98)
        evaluator = Evaluate(session)
        metrics = evaluator.compute()
        health_score = (metrics.get("health") or {}).get("score")
        report_path = evaluator.export(str(episodes_dir / "report.html"))

        video_path = episodes_dir / "rgb.mp4"

        result = EpisodeResult(
            job_id=job_id,
            recording_id=recording.id,
            episode_dir=str(episodes_dir),
            video_path=str(video_path) if video_path.exists() else None,
            report_path=report_path,
            health_score=health_score,
            manifest=manifest,
        )
        db.add(result)
        recording.status = RecordingStatus.processed
        db.add(recording)
        db.commit()

        _update_job(
            db,
            job_id,
            status=JobStatus.done,
            stage="done",
            progress_pct=100,
            finished_at=datetime.utcnow(),
        )

    except PipelineFailure as exc:
        logger.warning("Job %s failed: %s", job_id, exc)
        _update_job(
            db,
            job_id,
            status=JobStatus.failed,
            error_message=str(exc),
            finished_at=datetime.utcnow(),
        )
    except Exception as exc:  # truly unexpected — log full traceback, never swallow
        logger.exception("Job %s crashed unexpectedly", job_id)
        _update_job(
            db,
            job_id,
            status=JobStatus.failed,
            error_message=f"Unexpected error: {exc}\n{traceback.format_exc()[-2000:]}",
            finished_at=datetime.utcnow(),
        )
    finally:
        db.close()


def _log_unhandled(future) -> None:
    exc = future.exception()
    if exc is not None:
        logger.error("Pipeline job future raised unhandled exception: %r", exc)


def submit_job(job_id: str, recording_path: str) -> None:
    future = executor.submit(run_pipeline, job_id, recording_path)
    future.add_done_callback(_log_unhandled)
