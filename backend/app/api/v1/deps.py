from dataclasses import dataclass

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase import AuthApiError, Client

from app.auth.supabase_client import get_supabase_client

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthenticatedUser:
    """Identity derived from a verified Supabase access token."""

    user_id: str
    email: str | None
    name: str | None
    avatar_url: str | None


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    supabase: Client = Depends(get_supabase_client),
) -> AuthenticatedUser:
    """Verify the Bearer token with Supabase Auth and return the identity.

    The identity is always produced from a server-side verification of the
    access token. A user ID supplied by the client is never trusted.
    """
    auth_header = "WWW-Authenticate"
    auth_header_value = 'Bearer realm="api", error="invalid_token"'

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={auth_header: auth_header_value},
        )

    token = credentials.credentials
    try:
        response = supabase.auth.get_user(token)
    except AuthApiError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={auth_header: auth_header_value},
        )

    user = response.user
    metadata = user.user_metadata or {}
    return AuthenticatedUser(
        user_id=user.id,
        email=user.email,
        name=metadata.get("name"),
        avatar_url=metadata.get("avatar_url"),
    )