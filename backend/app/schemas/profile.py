from uuid import UUID

from pydantic import BaseModel


class ProfileSchema(BaseModel):
    """Safe representation of a user's public profile."""

    id: UUID
    email: str
    name: str
    avatar_url: str | None = None


class ProfileUpdateSchema(BaseModel):
    """Accepted fields when a user updates their own profile."""

    name: str | None = None
    avatar_url: str | None = None