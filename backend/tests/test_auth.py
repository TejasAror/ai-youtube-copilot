from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.testclient import TestClient
from supabase import AuthApiError

from app.api.v1.deps import AuthenticatedUser, get_current_user
from app.auth.supabase_client import get_supabase_client
from app.db.session import get_db
from app.main import app

TEST_USER_ID = "11111111-1111-1111-1111-111111111111"
VALID_TOKEN = "valid-access-token"
INVALID_TOKEN = "invalid-access-token"
EXPIRED_TOKEN = "expired-access-token"


class FakeUser:
    def __init__(self, user_id: str, email: str | None, metadata: dict[str, Any]) -> None:
        self.id = user_id
        self.email = email
        self.user_metadata = metadata


class FakeAuthResponse:
    def __init__(self, user: FakeUser) -> None:
        self.user = user


class FakeAuth:
    def __init__(self) -> None:
        self.users = {
            VALID_TOKEN: FakeAuthResponse(
                FakeUser(
                    TEST_USER_ID,
                    "creator@example.com",
                    {"name": "Creator", "avatar_url": "https://example.com/a.png"},
                )
            )
        }

    def get_user(self, token: str):
        if token == EXPIRED_TOKEN:
            raise AuthApiError("JWT expired", 401, None)
        if token == INVALID_TOKEN:
            raise AuthApiError("invalid JWT", 401, None)
        return self.users[token]


class FakeSupabase:
    def __init__(self, auth: FakeAuth) -> None:
        self.auth = auth


class FakeProfile:
    def __init__(
        self,
        profile_id: str,
        email: str,
        name: str,
        avatar_url: str | None,
    ) -> None:
        self.id = UUID(profile_id)
        self.email = email
        self.name = name
        self.avatar_url = avatar_url
        now = datetime.now(timezone.utc)
        self.created_at = now
        self.updated_at = now


class FakeResult:
    def __init__(self, value: Any) -> None:
        self._value = value

    def scalar_one_or_none(self):
        return self._value


class FakeDB:
    def __init__(self, profile: FakeProfile | None = None) -> None:
        self.profile = profile

    def execute(self, stmt) -> FakeResult:
        return FakeResult(self.profile)


@pytest.fixture
def fake_supabase() -> FakeSupabase:
    return FakeSupabase(FakeAuth())


@pytest.fixture
def auth_app(fake_supabase: FakeSupabase) -> TestClient:
    def fake_supabase_client():
        return fake_supabase

    def fake_get_db():
        yield FakeDB(
            FakeProfile(
                TEST_USER_ID, "creator@example.com", "Creator", "https://example.com/a.png"
            )
        )

    app.dependency_overrides[get_supabase_client] = fake_supabase_client
    app.dependency_overrides[get_db] = fake_get_db
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def test_auth_me_unauthenticated_returns_401(client: TestClient) -> None:
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 401


def test_auth_me_invalid_token_returns_401(auth_app: TestClient) -> None:
    response = auth_app.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {INVALID_TOKEN}"}
    )
    assert response.status_code == 401


def test_auth_me_expired_token_returns_401(auth_app: TestClient) -> None:
    response = auth_app.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {EXPIRED_TOKEN}"}
    )
    assert response.status_code == 401


def test_auth_me_non_bearer_scheme_returns_401(auth_app: TestClient) -> None:
    response = auth_app.get(
        "/api/v1/auth/me", headers={"Authorization": VALID_TOKEN}
    )
    assert response.status_code == 401


def test_auth_me_valid_token_returns_profile(auth_app: TestClient) -> None:
    response = auth_app.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {VALID_TOKEN}"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == TEST_USER_ID
    assert body["email"] == "creator@example.com"
    assert body["name"] == "Creator"
    assert body["avatar_url"] == "https://example.com/a.png"


def test_auth_me_valid_token_without_profile_returns_404(auth_app: TestClient) -> None:
    auth_app.app.dependency_overrides[get_db] = lambda: (_ for _ in ()).throw()

    def empty_db():
        yield FakeDB(None)

    auth_app.app.dependency_overrides[get_db] = empty_db
    with TestClient(auth_app.app) as client:
        response = client.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {VALID_TOKEN}"}
        )
    assert response.status_code == 404


def test_get_current_user_derives_identity_from_token(fake_supabase: FakeSupabase) -> None:
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=VALID_TOKEN)
    user = get_current_user(credentials, fake_supabase)
    assert isinstance(user, AuthenticatedUser)
    assert user.user_id == TEST_USER_ID
    assert user.email == "creator@example.com"
    assert user.name == "Creator"


def test_get_current_user_rejects_invalid_token(fake_supabase: FakeSupabase) -> None:
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=INVALID_TOKEN)
    with pytest.raises(HTTPException) as excinfo:
        get_current_user(credentials, fake_supabase)
    assert excinfo.value.status_code == 401


def test_get_current_user_rejects_expired_token(fake_supabase: FakeSupabase) -> None:
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=EXPIRED_TOKEN)
    with pytest.raises(HTTPException) as excinfo:
        get_current_user(credentials, fake_supabase)
    assert excinfo.value.status_code == 401