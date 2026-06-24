from pydantic import BaseModel, EmailStr


class SignupRequest(BaseModel):
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class RecordingOut(BaseModel):
    id: str
    filename: str
    size_bytes: int
    status: str
    duration_sec: float | None
    topic_counts: dict | None
    invalid_reason: str | None

    class Config:
        from_attributes = True


class JobOut(BaseModel):
    id: str
    recording_id: str
    status: str
    progress_pct: float
    stage: str | None
    error_message: str | None

    class Config:
        from_attributes = True


class EpisodeResultOut(BaseModel):
    id: str
    episode_dir: str
    video_path: str | None
    report_path: str | None
    health_score: float | None
    manifest: dict | None

    class Config:
        from_attributes = True


class RecordingDetailOut(RecordingOut):
    latest_job: JobOut | None = None
    episode_result: EpisodeResultOut | None = None
