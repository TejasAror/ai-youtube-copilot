"""One-time Supabase Storage setup for the private ``videos`` bucket.

This module is idempotent: it creates the bucket and its storage RLS policies
only if they do not already exist. It is meant for development/ops use, not as
part of the FastAPI request path.

Run from ``backend/``:

    python -m app.db.storage_setup

This keeps user uploads private:
  - The bucket is ``public=False`` (objects are never publicly downloadable).
  - RLS on ``storage.objects`` restricts SELECT/INSERT/UPDATE/DELETE so that
    each authenticated user can only touch objects under their own directory
    ``{user_id}/...`` (the first path segment equals ``auth.uid()``).
"""
from sqlalchemy import create_engine, text
from supabase import create_client

from app.core.config import settings

BUCKET_NAME = "videos"

# Keep the Storage bucket limit aligned with the application's maximum upload
# size (backend/app/storage/supabase_storage.py). Verified against the live
# storage API: this project's Storage service rejects the requested limit when
# it exceeds 50 MB (HTTP 413 "Payload too large"), so the app enforces 50 MB.
BUCKET_FILE_SIZE_LIMIT = 50 * 1024 * 1024  # 50 MB
BUCKET_ALLOWED_MIME_TYPES = [
    "video/mp4",
    "video/quicktime",
    "video/webm",
    "application/octet-stream",
]


def _bucket_options() -> dict:
    """Bucket options shared by create and update (idempotent limits)."""
    return {
        "public": False,
        "file_size_limit": BUCKET_FILE_SIZE_LIMIT,
        "allowed_mime_types": BUCKET_ALLOWED_MIME_TYPES,
    }

STORAGE_POLICIES = [
    (
        "videos_storage_select_own",
        "SELECT",
        "USING (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text)",
        None,
    ),
    (
        "videos_storage_insert_own",
        "INSERT",
        None,
        "WITH CHECK (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text)",
    ),
    (
        "videos_storage_update_own",
        "UPDATE",
        "USING (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text)",
        "WITH CHECK (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text)",
    ),
    (
        "videos_storage_delete_own",
        "DELETE",
        "USING (bucket_id = 'videos' AND (storage.foldername(name))[1] = auth.uid()::text)",
        None,
    ),
]


def ensure_bucket() -> None:
    """Create the private ``videos`` bucket, or align its limits if it exists."""
    client = create_client(settings.supabase_url, settings.supabase_secret_key)
    try:
        client.storage.get_bucket(BUCKET_NAME)
        client.storage.update_bucket(BUCKET_NAME, _bucket_options())
        print(
            f"Bucket '{BUCKET_NAME}' already exists; updated to "
            f"50 MB max and video MIME types."
        )
    except Exception:
        client.storage.create_bucket(BUCKET_NAME, options=_bucket_options())
        print(
            f"Created private bucket '{BUCKET_NAME}' "
            f"(50 MB max, video MIME types)."
        )


def ensure_policies() -> None:
    """Create storage RLS policies scoped to the owner's directory."""
    engine = create_engine(settings.resolved_database_url)
    with engine.connect() as conn:
        existing = {
            row[0] for row in conn.execute(
                text(
                    "SELECT policyname FROM pg_policies "
                    "WHERE schemaname = 'storage' AND tablename = 'objects'"
                )
            )
        }
        for name, command, using, with_check in STORAGE_POLICIES:
            if name in existing:
                print(f"Policy '{name}' already exists.")
                continue
            sql = (
                f"CREATE POLICY {name} ON storage.objects "
                f"FOR {command} TO authenticated "
                f"{using or ''} {with_check or ''}".rstrip()
            )
            conn.execute(text(sql))
            print(f"Created policy '{name}'.")
        conn.commit()


def main() -> None:
    ensure_bucket()
    ensure_policies()
    print("Supabase Storage setup complete.")


if __name__ == "__main__":
    main()
