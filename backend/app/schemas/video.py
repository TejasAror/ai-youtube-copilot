from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel


class VideoSchema(BaseModel):
    """Response model for a single video."""

    id: UUID
    filename: str
    storage_url: str | None = None
    status: str
    duration: Decimal | None = None
    width: int | None = None
    height: int | None = None
    fps: Decimal | None = None
    has_audio: bool | None = None
    processed_at: datetime | None = None
    processing_error: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class VideoAnalysisSchema(BaseModel):
    """Response model for video analysis (transcript + future AI fields)."""

    video_id: UUID
    transcript: str | None = None
    summary: str | None = None
    topic: str | None = None
    audience: str | None = None
    tone: str | None = None
    key_topics: list | dict | None = None
    key_moments: list | dict | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class VideoProcessSchema(BaseModel):
    """Response model for the process request."""

    id: UUID
    status: str
    message: str | None = None
