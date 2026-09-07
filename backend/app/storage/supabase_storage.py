import io
import posixpath
from uuid import UUID

from supabase import Client

BUCKET_NAME = "videos"
# Matches the Supabase Storage bucket limit enforced for this project
# (see app/db/storage_setup.py). The storage service rejects any
# file_size_limit above this value with "Payload too large".
MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB

ALLOWED_EXTENSIONS = {".mp4", ".mov", ".webm"}


class StorageError(Exception):
    """Raised when an object cannot be placed in or removed from Storage."""


def build_storage_path(user_id: str, video_id: UUID, filename: str) -> str:
    """Build an isolated, collision-free storage path for a video.

    Path shape (private bucket, user-isolated, per-video directory):
        videos/{user_id}/{video_id}/original/{filename}
    """
    safe_filename = posixpath.basename(filename).replace("\\", "/")
    return posixpath.join(
        user_id,
        str(video_id),
        "original",
        safe_filename,
    )


def upload_video(
    supabase: Client,
    *,
    user_id: str,
    video_id: UUID,
    filename: str,
    content: io.BytesIO,
    content_type: str,
) -> str:
    """Upload a video to the private ``videos`` Supabase Storage bucket.

    Returns the storage path string on success. Raises ``StorageError`` when the
    upload does not complete, so callers can clean up the database record.
    """
    path = build_storage_path(user_id, video_id, filename)
    try:
        supabase.storage.from_(BUCKET_NAME).upload(
            path,
            content.getvalue(),
            {"content-type": content_type},
        )
    except Exception as exc:  # noqa: BLE001 - normalize any storage error
        raise StorageError(f"Storage upload failed: {exc}") from exc
    return path


def delete_video(supabase: Client, *, path: str) -> None:
    """Remove a single video object from Supabase Storage.

    Raises ``StorageError`` if the removal call itself fails so callers can
    report that deletion was not fully confirmed.
    """
    try:
        supabase.storage.from_(BUCKET_NAME).remove([path])
    except Exception as exc:  # noqa: BLE001
        raise StorageError(f"Storage deletion failed: {exc}") from exc


def download_video(supabase: Client, *, path: str) -> bytes:
    """Download a video object from the private ``videos`` Supabase Storage bucket.

    Returns the raw bytes of the file. Raises ``StorageError`` on failure.
    """
    try:
        return supabase.storage.from_(BUCKET_NAME).download(path)
    except Exception as exc:  # noqa: BLE001
        raise StorageError(f"Storage download failed: {exc}") from exc
