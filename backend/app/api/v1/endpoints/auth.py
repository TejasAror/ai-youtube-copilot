from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.deps import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.models.profile import Profile
from app.schemas.profile import ProfileSchema

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", response_model=ProfileSchema)
def get_me(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Profile:
    """Return the authenticated user's profile.

    The identifier comes from the verified Supabase access token, never from
    the client. The profile row is looked up in ``public.profiles``.
    """
    profile = db.execute(
        select(Profile).where(Profile.id == UUID(current_user.user_id))
    ).scalar_one_or_none()

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found",
        )

    return profile