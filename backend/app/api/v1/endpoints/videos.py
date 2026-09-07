import io
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.deps import AuthenticatedUser, get_current_user
from app.auth.supabase_client import get_supabase_client
from app.db.session import SessionLocal, get_db
from app.models.video import Video, VideoAnalysis
from app.schemas.video import VideoAnalysisSchema, VideoProcessSchema, VideoSchema
from app.services.video_processing import process_video
from app.storage.supabase_storage import (
    ALLOWED_EXTENSIONS,
    MAX_UPLOAD_SIZE_BYTES,
    StorageError,
    delete_video,
    upload_video,
)

router = APIRouter(prefix="/videos", tags=["videos"])


def _validate_filename(filename: str | None) -> tuple[str, str]:
    """Validate the uploaded filename + extension.

    Returns ``(safe_filename, extension)``. Raises a 400 for missing or
    unsupported extensions.
    """
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A video file is required.",
        )
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    full_ext = f".{ext}"
    if full_ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{full_ext}'. Allowed: .mp4, .mov, .webm",
        )
    return filename, full_ext


@router.get("", response_model=list[VideoSchema])
def list_videos(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Video]:
    """Return only the videos belonging to the authenticated user."""
    user_uuid = UUID(current_user.user_id)
    rows = db.execute(
        select(Video)
        .where(Video.user_id == user_uuid)
        .order_by(Video.created_at.desc())
    ).scalars().all()
    return list(rows)


@router.post("", response_model=VideoSchema, status_code=status.HTTP_201_CREATED)
def upload_video_endpoint(
    file: UploadFile,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    supabase: object = Depends(get_supabase_client),
) -> Video:
    """Upload a video for the authenticated user.

    The backend derives ``user_id`` from the verified Supabase access token —
    never from the client. Flow: validate file → create DB record → upload to
    private Storage bucket → update storage_url → status = uploaded.
    """
    filename, _ext = _validate_filename(file.filename)
    if file.size is not None and file.size > MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds the maximum upload size of 50 MB.",
        )

    content_type = file.content_type or "application/octet-stream"

    # Read the file contents in-memory (MVP: capped by the size check above).
    contents = file.file.read()
    if len(contents) > MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File exceeds the maximum upload size of 50 MB.",
        )

    user_uuid = UUID(current_user.user_id)
    video = Video(user_id=user_uuid, filename=filename, status="uploaded")

    try:
        db.add(video)
        db.commit()
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not create the video record.",
        ) from exc

    # Upload to Supabase Storage. If this fails, clean up the DB record and
    # report failure — never claim success when storage did not complete.
    try:
        path = upload_video(
            supabase,
            user_id=current_user.user_id,
            video_id=video.id,
            filename=filename,
            content=io.BytesIO(contents),
            content_type=content_type,
        )
    except StorageError as exc:
        db.delete(video)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Upload failed: {exc}",
        ) from exc

    video.storage_url = path
    video.status = "uploaded"
    try:
        db.add(video)
        db.commit()
        db.refresh(video)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        # Drop the object we already placed so we do not leave an orphaned file.
        try:
            delete_video(supabase, path=path)
        except StorageError:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not finalize the video record.",
        ) from exc

    return video


@router.get("/{video_id}", response_model=VideoSchema)
def get_video(
    video_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Video:
    """Return a single video if it belongs to the authenticated user."""
    user_uuid = UUID(current_user.user_id)
    video = db.execute(
        select(Video).where(
            Video.id == video_id,
            Video.user_id == user_uuid,
        )
    ).scalar_one_or_none()
    if video is None:
        # Return 404 to avoid leaking the existence of another user's video.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found",
        )
    return video


@router.delete("/{video_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_video_endpoint(
    video_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    supabase: object = Depends(get_supabase_client),
) -> JSONResponse:
    """Delete a video (Storage object + DB record) owned by the user."""
    user_uuid = UUID(current_user.user_id)
    video = db.execute(
        select(Video).where(
            Video.id == video_id,
            Video.user_id == user_uuid,
        )
    ).scalar_one_or_none()
    if video is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found",
        )

    # Remove the object from Storage first. If it fails, don't claim full
    # deletion — report the conflict so the user knows the record still exists.
    if video.storage_url:
        try:
            delete_video(supabase, path=video.storage_url)
        except StorageError as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Could not delete the stored video: {exc}",
            ) from exc

    db.delete(video)
    db.commit()
    return JSONResponse(status_code=status.HTTP_204_NO_CONTENT, content=None)


def _run_processing(video_id: UUID, user_id: str) -> None:
    """Background task callback: run the processing pipeline in a fresh session."""
    db = SessionLocal()
    supabase = get_supabase_client()
    try:
        process_video(db, video_id=video_id, user_id=user_id, supabase=supabase)
    except Exception:  # noqa: BLE001
        # Already handled inside process_video (status=failed). Log and continue.
        import logging

        logging.getLogger(__name__).exception(
            "Background processing failed for video %s", video_id
        )
    finally:
        db.close()


@router.post("/{video_id}/process", response_model=VideoProcessSchema)
def process_video_endpoint(
    video_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VideoProcessSchema:
    """Start (or retry) processing for an owned video.

    If status is ``uploaded`` or ``failed``, sets status = processing and starts
    the pipeline in the background, returning 202 Accepted immediately.
    If status is ``processing``, returns a 409 conflict.
    If status is ``completed``, returns 200 with a message (no-op).
    """
    user_uuid = UUID(current_user.user_id)
    video = db.execute(
        select(Video).where(
            Video.id == video_id,
            Video.user_id == user_uuid,
        )
    ).scalar_one_or_none()
    if video is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found",
        )

    current_status = video.status

    if current_status == "completed":
        return VideoProcessSchema(
            id=video_id,
            status=current_status,
            message="Video has already been processed.",
        )

    if current_status == "processing":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Video is already being processed.",
        )

    if current_status not in ("uploaded", "failed"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot process video with status '{current_status}'.",
        )

    if not video.storage_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Video has no stored file; cannot process.",
        )

    # Mark as processing and enqueue the background task.
    video.status = "processing"
    video.processing_error = None
    db.add(video)
    db.commit()

    background_tasks.add_task(_run_processing, video.id, current_user.user_id)

    return VideoProcessSchema(id=video_id, status="processing", message=None)


@router.get("/{video_id}/analysis", response_model=VideoAnalysisSchema)
def get_video_analysis(
    video_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VideoAnalysis:
    """Return the analysis/transcript for an owned video.

    Returns 404 for non-owned videos or when analysis does not exist (non-disclosing).
    """
    user_uuid = UUID(current_user.user_id)
    video = db.execute(
        select(Video).where(
            Video.id == video_id,
            Video.user_id == user_uuid,
        )
    ).scalar_one_or_none()
    if video is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Analysis not found",
        )

    analysis = db.execute(
        select(VideoAnalysis).where(VideoAnalysis.video_id == video_id)
    ).scalar_one_or_none()
    if analysis is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Analysis not found",
        )

    return analysis
