from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from app.db.session import get_db
from app.auth.supabase_client import get_supabase_client
from app.main import app
from app.models.video import Video
from app.storage.supabase_storage import StorageError

TEST_USER_ID = "11111111-1111-1111-1111-111111111111"
OTHER_USER_ID = "22222222-2222-2222-2222-222222222222"
VALID_TOKEN = "valid-access-token"


class FakeUser:
    def __init__(self, user_id: str) -> None:
        self.id = user_id
        self.email = "creator@example.com"
        self.user_metadata = {"name": "Creator"}


class FakeAuthResponse:
    def __init__(self, user: FakeUser) -> None:
        self.user = user


class FakeAuth:
    def get_user(self, token: str):
        if token == VALID_TOKEN:
            return FakeAuthResponse(FakeUser(TEST_USER_ID))
        raise StorageError("invalid token")


class FakeBucket:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.removed: list[str] = []

    def upload(self, path: str, data: bytes, options: dict | None = None) -> None:
        self.objects[path] = data

    def remove(self, paths: list[str]) -> list[dict[str, Any]]:
        self.removed.extend(paths)
        return [{"name": p} for p in paths]


class FakeStorage:
    def __init__(self) -> None:
        self.bucket = FakeBucket()

    def from_(self, bucket: str) -> FakeBucket:
        return self.bucket


class FakeSupabase:
    def __init__(self) -> None:
        self.auth = FakeAuth()
        self.storage = FakeStorage()


def make_video(user_id: str, filename: str = "my-video.mp4", video_id: str | None = None) -> Video:
    vid = video_id or str(uuid4())
    return Video(
        id=UUID(vid),
        user_id=UUID(user_id),
        filename=filename,
        storage_url=None,
        status="uploaded",
        duration=None,
        created_at=datetime.now(timezone.utc),
    )


class FakeResult:
    """Result object that supports scalar_one_or_none and scalars().all()."""

    def __init__(self, videos: list[Video]) -> None:
        self._videos = videos

    def scalar_one_or_none(self):
        return self._videos[0] if self._videos else None

    def scalars(self):
        return FakeScalars(self._videos)


class FakeScalars:
    def __init__(self, videos: list[Video]) -> None:
        self._videos = videos

    def all(self):
        return self._videos


class FakeDB:
    """In-memory fake Session.

    Maintains a list of videos. Each endpoint makes at most ONE meaningful
    execute(). We expose results via a configurable ``query_rows`` that tests
    set to whatever that query should return.
    """

    def __init__(self, videos: list[Video] | None = None) -> None:
        self.videos = videos if videos is not None else []
        self.added: list[Video] = []
        self.deleted: list[Video] = []
        self.commit_calls = 0
        self.fail_commit = False
        self.to_return: list[Video] = []

    def execute(self, stmt):
        return FakeResult(self.to_return)

    def add(self, obj) -> None:
        self.added.append(obj)

    def delete(self, obj) -> None:
        self.deleted.append(obj)

    def commit(self) -> None:
        if self.fail_commit:
            raise RuntimeError("db commit failed")
        self.commit_calls += 1
        for obj in self.added:
            if not obj.id:
                obj.id = uuid4()
            if not obj.created_at:
                obj.created_at = datetime.now(timezone.utc)
            if obj not in self.videos:
                self.videos.append(obj)
        self.added = []
        for obj in self.deleted:
            if obj in self.videos:
                self.videos.remove(obj)
        self.deleted = []

    def rollback(self) -> None:
        self.added = []

    def refresh(self, obj) -> None:
        if not obj.id:
            obj.id = uuid4()
        if not obj.created_at:
            obj.created_at = datetime.now(timezone.utc)


@pytest.fixture
def fake_supabase() -> FakeSupabase:
    return FakeSupabase()


@pytest.fixture
def client(fake_supabase: FakeSupabase):
    """Client wired to a fake supabase and a fresh fake DB for each test."""
    fake_db = FakeDB()

    app.dependency_overrides[get_supabase_client] = lambda: fake_supabase
    app.dependency_overrides[get_db] = lambda: (_ for _ in ()).__next__() and None
    # Simpler: override get_db to yield the shared fake_db.

    def fake_get_db():
        yield fake_db

    app.dependency_overrides[get_db] = fake_get_db

    with TestClient(app) as c:
        c._fake_db = fake_db
        c._fake_supabase = fake_supabase
        yield c

    app.dependency_overrides.clear()


AUTH_HEADERS = {"Authorization": f"Bearer {VALID_TOKEN}"}


def test_upload_video_unauthenticated_returns_401(client: TestClient) -> None:
    response = client.post(
        "/api/v1/videos",
        files={"file": ("v.mp4", b"data", "video/mp4")},
    )
    assert response.status_code == 401


def test_upload_video_supported_type_success(client: TestClient) -> None:
    response = client.post(
        "/api/v1/videos",
        headers=AUTH_HEADERS,
        files={"file": ("my-video.mp4", b"video-bytes", "video/mp4")},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["filename"] == "my-video.mp4"
    assert body["status"] == "uploaded"
    assert body["duration"] is None
    assert body["storage_url"].startswith(f"{TEST_USER_ID}/")
    assert "/original/my-video.mp4" in body["storage_url"]


def test_upload_video_creates_db_record_and_storage_object(client: TestClient) -> None:
    client.post(
        "/api/v1/videos",
        headers=AUTH_HEADERS,
        files={"file": ("clip.mov", b"bytes", "video/quicktime")},
    )
    assert len(client._fake_db.videos) == 1
    record = client._fake_db.videos[0]
    assert record.user_id == UUID(TEST_USER_ID)
    assert record.filename == "clip.mov"
    assert record.status == "uploaded"
    assert len(client._fake_supabase.storage.bucket.objects) == 1


def test_upload_video_unsupported_type_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/videos",
        headers=AUTH_HEADERS,
        files={"file": ("clip.txt", b"text", "text/plain")},
    )
    assert response.status_code == 400
    assert len(client._fake_db.videos) == 0
    assert len(client._fake_supabase.storage.bucket.objects) == 0


def test_upload_video_no_extension_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/videos",
        headers=AUTH_HEADERS,
        files={"file": ("clip", b"data", "video/quicktime")},
    )
    assert response.status_code == 400


def test_list_videos_returns_only_user_videos(client: TestClient) -> None:
    own = make_video(TEST_USER_ID, filename="mine.mp4")
    other = make_video(OTHER_USER_ID, filename="theirs.mp4")
    client._fake_db.videos = [own, other]
    client._fake_db.to_return = [own]

    response = client.get("/api/v1/videos", headers=AUTH_HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert len(body) == 1
    assert body[0]["filename"] == "mine.mp4"


def test_list_videos_unauthenticated_returns_401(client: TestClient) -> None:
    response = client.get("/api/v1/videos")
    assert response.status_code == 401


def test_get_video_owned_by_user(client: TestClient) -> None:
    own = make_video(TEST_USER_ID, filename="mine.mp4")
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.get(f"/api/v1/videos/{own.id}", headers=AUTH_HEADERS)
    assert response.status_code == 200
    assert response.json()["filename"] == "mine.mp4"
    assert response.json()["status"] == "uploaded"


def test_get_video_other_users_video_returns_404(client: TestClient) -> None:
    other = make_video(OTHER_USER_ID, filename="theirs.mp4")
    client._fake_db.videos = [other]
    client._fake_db.to_return = []

    response = client.get(f"/api/v1/videos/{other.id}", headers=AUTH_HEADERS)
    assert response.status_code == 404


def test_get_video_missing_returns_404(client: TestClient) -> None:
    client._fake_db.to_return = []
    response = client.get(
        f"/api/v1/videos/{uuid4()}", headers=AUTH_HEADERS
    )
    assert response.status_code == 404


def test_delete_video_deletes_record_and_storage(client: TestClient) -> None:
    own = make_video(TEST_USER_ID, filename="mine.mp4")
    own.storage_url = f"{TEST_USER_ID}/{own.id}/original/mine.mp4"
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.delete(f"/api/v1/videos/{own.id}", headers=AUTH_HEADERS)
    assert response.status_code == 204
    assert own not in client._fake_db.videos
    assert own.storage_url in client._fake_supabase.storage.bucket.removed


def test_delete_video_cannot_delete_other_users(client: TestClient) -> None:
    other = make_video(OTHER_USER_ID, filename="theirs.mp4")
    other.storage_url = f"{OTHER_USER_ID}/{other.id}/original/theirs.mp4"
    client._fake_db.videos = [other]
    client._fake_db.to_return = []

    response = client.delete(f"/api/v1/videos/{other.id}", headers=AUTH_HEADERS)
    assert response.status_code == 404
    assert other not in client._fake_db.deleted


def test_delete_video_unauthenticated_returns_401(client: TestClient) -> None:
    response = client.delete(f"/api/v1/videos/{uuid4()}")
    assert response.status_code == 401


def test_upload_failure_cleans_up_db_record(client: TestClient) -> None:
    # Make storage upload fail after DB record creation.
    real_upload = client._fake_supabase.storage.bucket.upload

    def fail_upload(path, data, options=None):
        raise StorageError("storage unavailable")

    client._fake_supabase.storage.bucket.upload = fail_upload

    response = client.post(
        "/api/v1/videos",
        headers=AUTH_HEADERS,
        files={"file": ("fail.mp4", b"data", "video/mp4")},
    )
    assert response.status_code == 500
    assert len(client._fake_db.videos) == 0
    assert len(client._fake_supabase.storage.bucket.objects) == 0
