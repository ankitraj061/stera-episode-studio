"""Scans RECORDINGS_DIR for .mcap files and upserts cheap metadata.

Uses MCAPRawReader.summary() rather than the full MCAPReader/frames() sync —
summary() only reads the MCAP index/statistics, so listing a directory of
large recordings stays cheap even before anyone clicks "process".
"""

from pathlib import Path

from sqlalchemy.orm import Session
from stera.data import MCAPRawReader

from app.config import settings
from app.models import Recording, RecordingStatus


def scan_recordings(db: Session) -> list[Recording]:
    recordings_dir = Path(settings.recordings_dir)
    recordings_dir.mkdir(parents=True, exist_ok=True)

    results: list[Recording] = []
    # Real recordings ship one-per-session-subfolder (see DECISIONS.md), not flat in the
    # configured directory, so this has to walk recursively rather than glob("*.mcap").
    for path in sorted(recordings_dir.glob("**/*.mcap")):
        existing = db.query(Recording).filter(Recording.path == str(path)).first()
        size_bytes = path.stat().st_size

        if existing and existing.size_bytes == size_bytes:
            # Unchanged since last scan; don't re-parse.
            results.append(existing)
            continue

        record = existing or Recording(filename=path.name, path=str(path))
        record.filename = path.name
        record.size_bytes = size_bytes

        try:
            summary = MCAPRawReader(path).summary()
            record.duration_sec = summary.get("duration_sec")
            record.topic_counts = summary.get("topics")
            record.status = RecordingStatus.discovered
            record.invalid_reason = None
        except Exception as exc:  # noqa: BLE001 - genuinely any decode failure means "invalid"
            record.duration_sec = None
            record.topic_counts = None
            record.status = RecordingStatus.invalid
            record.invalid_reason = f"{type(exc).__name__}: {exc}"

        db.add(record)
        results.append(record)

    db.commit()
    return results
