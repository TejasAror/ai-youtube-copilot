from functools import lru_cache

from supabase import Client, create_client

from app.core.config import settings


@lru_cache
def get_supabase_client() -> Client:
    """Return a shared Supabase client for server-side operations.

    Uses SUPABASE_URL and SUPABASE_SECRET_KEY. The secret key is only ever
    used on the backend and is never exposed to the browser.
    """
    return create_client(settings.supabase_url, settings.supabase_secret_key)