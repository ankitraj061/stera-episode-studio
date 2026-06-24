from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import EpisodeResult, User
from app.security import get_current_user

router = APIRouter(prefix="/episodes", tags=["episodes"])


def _safe_file(stored_path: str | None, episodes_root: Path) -> Path:
    """Resolve a DB-stored path and refuse to serve anything outside episodes_dir.

    Defense in depth: paths are server-generated (not user input), but every
    PII guarantee in this app rests on "only this authenticated route can ever
    read processed output", so this is the one place that gets a hard check
    rather than trusting the column value.
    """
    if not stored_path:
        raise HTTPException(status_code=404, detail="No file recorded for this episode")
    resolved = Path(stored_path).resolve()
    if episodes_root.resolve() not in resolved.parents and resolved != episodes_root.resolve():
        raise HTTPException(status_code=404, detail="File not found")
    if not resolved.exists():
        raise HTTPException(status_code=404, detail="File not found")
    return resolved


def _get_episode(episode_id: str, db: Session) -> EpisodeResult:
    episode = db.get(EpisodeResult, episode_id)
    if not episode:
        raise HTTPException(status_code=404, detail="Episode not found")
    return episode


@router.get("/{episode_id}/video")
def get_video(episode_id: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    episode = _get_episode(episode_id, db)
    path = _safe_file(episode.video_path, Path(settings.episodes_dir))
    return FileResponse(path, media_type="video/mp4")


@router.get("/{episode_id}/report")
def get_report(episode_id: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    episode = _get_episode(episode_id, db)
    path = _safe_file(episode.report_path, Path(settings.episodes_dir))
    return FileResponse(path, media_type="text/html")
