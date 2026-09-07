"""Video processing pipeline: download → ffprobe → extract metadata → extract
audio → transcribe → store transcript → update status.

Business logic lives here (kept out of API endpoints). Uses FFmpeg/ffprobe from
the environment (installed inside the Docker container). Never exposes
filesystem paths or secrets to the client.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.video import Video, VideoAnalysis
from app.services.transcription import TranscriptionError, transcribe_audio
from app.storage.supabase_storage import StorageError, download_video

logger = logging.getLogger(__name__)

FFPROBE_BIN = os.environ.get("FFPROBE_BIN", "ffprobe")
FFMPEG_BIN = os.environ.get("FFMPEG_BIN", "ffmpeg")


class VideoProcessingError(Exception):
    """Raised when the video processing pipeline fails."""


def _run_command(cmd: list[str]) -> str:
    """Run a subprocess command and return its stdout. Raises on failure."""
    try:
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=1800,  # 30 minutes hard cap for large files
        )
    except FileNotFoundError as exc:
        raise VideoProcessingError(
            f"Required binary not found: {cmd[0]}. Install FFmpeg/ffprobe."
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise VideoProcessingError(
            f"Command timed out: {' '.join(cmd[:2])}"
        ) from exc
    except OSError as exc:
        raise VideoProcessingError(f"Failed to run command: {exc}") from exc

    if result.returncode != 0:
        raise VideoProcessingError(
            f"Command failed ({' '.join(cmd[:2])}) with exit code "
            f"{result.returncode}: {result.stderr[-500:]}"
        )
    return result.stdout


def _probe_metadata(media_path: str) -> dict:
    """Run ffprobe and return parsed JSON metadata for the media file."""
    output = _run_command(
        [
            FFPROBE_BIN,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            media_path,
        ]
    )
    try:
        return json.loads(output)
    except json.JSONDecodeError as exc:
        raise VideoProcessingError("Could not parse ffprobe output.") from exc


def _extract_metadata(probe: dict) -> dict:
    """Extract duration, width, height, FPS, and audio presence from ffprobe output.

    Handles videos with and without audio. Never crashes on missing fields.
    """
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    fps: float | None = None
    has_audio = False

    streams = probe.get("streams", [])
    video_stream = None
    audio_stream = None

    for stream in streams:
        codec_type = stream.get("codec_type")
        if codec_type == "video" and video_stream is None:
            video_stream = stream
        elif codec_type == "audio" and audio_stream is None:
            audio_stream = stream

    # Format-level duration is more reliable (covers all streams)
    format_duration = probe.get("format", {}).get("duration")
    if format_duration:
        try:
            duration = float(format_duration)
        except (TypeError, ValueError):
            duration = None

    if video_stream is not None:
        width = video_stream.get("width")
        height = video_stream.get("height")

        if duration is None:
            stream_duration = video_stream.get("duration")
            if stream_duration:
                try:
                    duration = float(stream_duration)
                except (TypeError, ValueError):
                    duration = None

        # FPS: prefer avg_frame_rate ("30/1"), fall back to r_frame_rate,
        # then tags-level fps (variable frame rate handling).
        avg = video_stream.get("avg_frame_rate")
        r_frame = video_stream.get("r_frame_rate")
        fps_val = _parse_frame_rate(avg) or _parse_frame_rate(r_frame)
        if fps_val is None:
            tags_fps = video_stream.get("tags", {}).get("DURATION")
            if tags_fps:
                try:
                    fps_val = float(tags_fps)
                except (TypeError, ValueError):
                    fps_val = None
        fps = fps_val

    if audio_stream is not None:
        has_audio = True

    return {
        "duration": round(duration, 3) if duration is not None else None,
        "width": width,
        "height": height,
        "fps": round(fps, 2) if fps is not None else None,
        "has_audio": has_audio,
    }


def _parse_frame_rate(rate: str | None) -> float | None:
    """Parse an ffprobe frame rate expression like '30/1' into a float."""
    if not rate:
        return None
    try:
        if "/" in rate:
            num, den = rate.split("/")
            num_f, den_f = float(num), float(den)
            if den_f == 0 or num_f == 0:
                return None
            value = num_f / den_f
            # Normalize common frame rates to avoid float drift (e.g. 29.97)
            for target in (30.0, 60.0, 25.0, 24.0, 50.0, 23.976, 29.97):
                if abs(value - target) < 0.01:
                    return target
            return value
        return float(rate)
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def _extract_audio(media_path: str, output_wav: str) -> None:
    """Extract audio from a video into the transcription-friendly WAV format.

    WAV, mono, 16 kHz. Uses ``-vn`` to drop the video stream.
    """
    _run_command(
        [
            FFMPEG_BIN,
            "-y",
            "-i",
            media_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            output_wav,
        ]
    )


def _parse_storage_path(storage_url: str | None) -> str | None:
    """Extract the storage path from a video record's storage_url.

    The stored storage_url is already the path (e.g.
    ``{user_id}/{video_id}/original/{filename}``). Return it unchanged if set.
    """
    return storage_url


def _resolve_video(db: Session, video_id: UUID, user_id: str) -> Video:
    """Load a video and verify ownership."""
    from sqlalchemy import select

    user_uuid = UUID(user_id)
    video = db.execute(
        select(Video).where(
            Video.id == video_id,
            Video.user_id == user_uuid,
        )
    ).scalar_one_or_none()
    if video is None:
        raise VideoProcessingError("Video not found or not owned by user.")
    return video


def _apply_metadata(video: Video, metadata: dict) -> None:
    """Copy extracted metadata onto the video record."""
    video.duration = metadata.get("duration")
    video.width = metadata.get("width")
    video.height = metadata.get("height")
    video.fps = metadata.get("fps")
    video.has_audio = metadata.get("has_audio")


def _store_analysis(db: Session, video_id: UUID, transcript: str) -> None:
    """Create or update the video_analysis row for a video."""
    from sqlalchemy import select

    analysis = db.execute(
        select(VideoAnalysis).where(VideoAnalysis.video_id == video_id)
    ).scalar_one_or_none()

    if analysis is None:
        analysis = VideoAnalysis(video_id=video_id, transcript=transcript)
        db.add(analysis)
    else:
        analysis.transcript = transcript
        db.add(analysis)

    db.commit()


def _cleanup_dir(work_dir: str) -> None:
    """Best-effort recursive deletion of a temporary processing directory."""
    try:
        shutil.rmtree(work_dir, ignore_errors=True)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to clean up temp dir %s: %s", work_dir, exc)


def process_video(
    db: Session,
    *,
    video_id: UUID,
    user_id: str,
    supabase: object = None,
) -> Video:
    """Run the full processing pipeline for a video.

    Flow: load video → verify ownership → status=processing → download from
    Storage → ffprobe → store metadata → extract audio (if present) →
    transcribe → store transcript → status=completed.

    On any failure, sets status=failed with a safe human-readable error, and
    always cleans up temporary files.
    """
    from datetime import datetime, timezone

    # Ownership check first — must succeed before we set status to processing.
    video = _resolve_video(db, video_id, user_id)

    # Update status to processing
    video.status = "processing"
    video.processing_error = None
    db.add(video)
    db.commit()

    work_dir = tempfile.mkdtemp(prefix=f"video-process-{video.id}-")
    try:
        path = _parse_storage_path(video.storage_url)
        if not path:
            raise VideoProcessingError("Video has no storage path; cannot process.")

        if supabase is None:
            raise VideoProcessingError("Storage client unavailable.")

        # 1. Download the original video from private Storage
        logger.info("Downloading video %s from storage", video.id)
        raw = download_video(supabase, path=path)
        media_path = os.path.join(work_dir, "source")
        media_ext = Path(video.filename).suffix or ".mp4"
        media_path = media_path + media_ext
        with open(media_path, "wb") as f:
            f.write(raw)
        del raw

        # 2/3. Extract metadata via ffprobe
        logger.info("Probing video %s", video.id)
        probe = _probe_metadata(media_path)
        metadata = _extract_metadata(probe)
        _apply_metadata(video, metadata)
        db.add(video)
        db.commit()

        # 4/5. Extract audio if the video has an audio stream
        transcript = ""
        if metadata.get("has_audio"):
            audio_path = os.path.join(work_dir, "audio.wav")
            logger.info("Extracting audio for video %s", video.id)
            _extract_audio(media_path, audio_path)
            if os.path.exists(audio_path):
                # 6. Transcribe the extracted audio
                logger.info("Transcribing audio for video %s", video.id)
                try:
                    transcript = transcribe_audio(audio_path)
                except TranscriptionError as exc:
                    raise VideoProcessingError(f"Transcription failed: {exc}") from exc
        else:
            transcript = "[No audio detected in this video.]"

        # 7. Store the transcript in video_analysis
        logger.info("Storing analysis for video %s", video.id)
        _store_analysis(db, video.id, transcript)

        # 8. Finalize: status=completed, processed_at, clear error
        video.status = "completed"
        video.processed_at = datetime.now(timezone.utc)
        video.processing_error = None
        db.add(video)
        db.commit()

        logger.info("Video %s processed successfully", video.id)
        return video

    except VideoProcessingError as exc:
        _fail_video(db, video, str(exc))
        raise
    except StorageError as exc:
        _fail_video(db, video, f"Could not download video from storage: {exc}")
        raise VideoProcessingError(str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("Unexpected error processing video %s", video.id)
        _fail_video(db, video, "Unexpected error during video processing.")
        raise VideoProcessingError("Video processing failed unexpectedly.") from exc
    finally:
        _cleanup_dir(work_dir)


def _fail_video(db: Session, video: Video, message: str) -> None:
    """Set a video's status to failed with a safe human-readable error."""
    try:
        video.status = "failed"
        video.processing_error = message[:2000]
        db.add(video)
        db.commit()
    except Exception as exc:  # noqa: BLE001
        # Never let cleanup failure mask the original error.
        logger.exception("Failed to persist error state for video %s", video.id)


def has_inflight_processing(db: Session, video_id: UUID) -> bool:
    """Return True if a video's status is processing."""
    from sqlalchemy import select

    video = db.execute(select(Video).where(Video.id == video_id)).scalar_one_or_none()
    return video is not None and video.status == "processing"
