from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import EpisodeResult, Job, JobStatus, Recording, RecordingStatus, User
from app.pipeline import submit_job
from app.scanning import scan_recordings
from app.schemas import EpisodeResultOut, JobOut, RecordingDetailOut, RecordingOut
from app.security import get_current_user

router = APIRouter(prefix="/recordings", tags=["recordings"])


@router.post("/scan", response_model=list[RecordingOut])
def scan(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return scan_recordings(db)


@router.get("", response_model=list[RecordingOut])
def list_recordings(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(Recording).order_by(Recording.discovered_at.desc()).all()


@router.get("/{recording_id}", response_model=RecordingDetailOut)
def get_recording(recording_id: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    recording = db.get(Recording, recording_id)
    if not recording:
        raise HTTPException(status_code=404, detail="Recording not found")

    latest_job = (
        db.query(Job)
        .filter(Job.recording_id == recording_id)
        .order_by(Job.created_at.desc())
        .first()
    )
    episode_result = (
        db.query(EpisodeResult)
        .filter(EpisodeResult.recording_id == recording_id)
        .order_by(EpisodeResult.created_at.desc())
        .first()
    )

    out = RecordingDetailOut.model_validate(recording)
    out.latest_job = JobOut.model_validate(latest_job) if latest_job else None
    out.episode_result = EpisodeResultOut.model_validate(episode_result) if episode_result else None
    return out


@router.post("/{recording_id}/process", response_model=JobOut)
def process_recording(
    recording_id: str,
    force: bool = False,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    recording = db.get(Recording, recording_id)
    if not recording:
        raise HTTPException(status_code=404, detail="Recording not found")
    if recording.status == RecordingStatus.invalid:
        raise HTTPException(status_code=400, detail=f"Recording is invalid: {recording.invalid_reason}")

    existing_result = (
        db.query(EpisodeResult).filter(EpisodeResult.recording_id == recording_id).first()
    )
    if existing_result and not force:
        raise HTTPException(
            status_code=409,
            detail="Recording already processed; pass force=true to reprocess",
        )

    active_job = (
        db.query(Job)
        .filter(Job.recording_id == recording_id, Job.status.in_([JobStatus.queued, JobStatus.running]))
        .first()
    )
    if active_job:
        return active_job

    job = Job(recording_id=recording_id, status=JobStatus.queued)
    db.add(job)
    db.commit()
    db.refresh(job)

    submit_job(job.id, recording.path)
    return job
