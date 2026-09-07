"""Tests for the Day 4 video processing pipeline.

Uses fake Storage/DB and mocks FFmpeg/ffprobe and transcription so the suite
runs without real binaries or paid APIs.
"""

import json
from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.v1.endpoints.videos import _run_processing
from app.auth.supabase_client import get_supabase_client
from app.db.session import get_db
from app.main import app
from app.models.video import Video, VideoAnalysis
from app.services import video_processing
from app.services.video_processing import _extract_metadata, _parse_frame_rate

from tests.test_videos import (
    AUTH_HEADERS,
    OTHER_USER_ID,
    TEST_USER_ID,
    FakeResult,
    FakeSupabase,
    make_video,
)

# --- Shared helpers ---------------------------------------------------------


def make_probe(
    duration: float = 123.42,
    width: int = 1920,
    height: int = 1080,
    fps: str = "30/1",
    has_audio: bool = True,
) -> dict:
    """Build a dict that ffprobe would parse for a synthetic video."""
    streams = [
        {
            "codec_type": "video",
            "width": width,
            "height": height,
            "avg_frame_rate": fps,
            "r_frame_rate": fps,
        }
    ]
    if has_audio:
        streams.append({"codec_type": "audio"})
    return {"format": {"duration": str(duration)}, "streams": streams}


class PipelineDB:
    """In-memory Session for the processing pipeline.

    ``execute`` inspects the SELECT target: Video queries return ``to_return``
    (or the ``videos`` pool when not set), VideoAnalysis queries return
    ``analyses``. Tests set ``to_return`` to mirror what the real WHERE clause
    would produce (e.g. nothing for a non-owner query).
    """

    def __init__(self, videos=None, analyses=None) -> None:
        self.videos = videos if videos is not None else []
        self.analyses = analyses if analyses is not None else []
        self.added: list = []
        self.deleted: list = []
        self.commit_calls = 0
        self.fail_commit = False
        self.to_return: list | None = None

    def execute(self, stmt):
        entity = None
        try:
            entity = stmt.column_descriptions[0]["entity"]
        except Exception:  # noqa: BLE001
            entity = None
        if entity is VideoAnalysis:
            return FakeResult(self.analyses)
        rows = self.to_return if self.to_return is not None else self.videos
        return FakeResult(rows)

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
            if isinstance(obj, VideoAnalysis):
                if obj not in self.analyses:
                    self.analyses.append(obj)
            elif obj not in self.videos:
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


def _make_processing_video(status="uploaded", has_storage=True) -> Video:
    own = make_video(TEST_USER_ID, filename="mine.mp4")
    own.id = uuid4()
    if has_storage:
        own.storage_url = f"{TEST_USER_ID}/{own.id}/original/mine.mp4"
    own.status = status
    return own


# ---------------------------------------------------------------------------
# Metadata extraction unit tests
# ---------------------------------------------------------------------------


def test_parse_frame_rate_handles_division():
    assert _parse_frame_rate("30/1") == 30.0
    assert _parse_frame_rate("60/1") == 60.0


def test_parse_frame_rate_normalizes_common_rates():
    assert _parse_frame_rate("30000/1001") == 29.97
    assert _parse_frame_rate("24000/1001") == 23.976


def test_parse_frame_rate_handles_invalid():
    assert _parse_frame_rate("") is None
    assert _parse_frame_rate("0/0") is None
    assert _parse_frame_rate("abc") is None


def test_extract_metadata_with_full_info():
    meta = _extract_metadata(make_probe())
    assert meta["duration"] == 123.42
    assert meta["width"] == 1920
    assert meta["height"] == 1080
    assert meta["fps"] == 30.0
    assert meta["has_audio"] is True


def test_extract_metadata_no_audio():
    meta = _extract_metadata(make_probe(has_audio=False))
    assert meta["has_audio"] is False
    assert meta["width"] == 1920


def test_extract_metadata_missing_streams_does_not_crash():
    meta = _extract_metadata({"format": {"duration": "10"}, "streams": []})
    assert meta["duration"] == 10.0
    assert meta["width"] is None
    assert meta["height"] is None
    assert meta["fps"] is None
    assert meta["has_audio"] is False


def test_extract_metadata_variable_fps():
    meta = _extract_metadata(make_probe(fps="29.97/1"))
    assert meta["fps"] == 29.97


# ---------------------------------------------------------------------------
# Endpoint tests
# ---------------------------------------------------------------------------


@pytest.fixture
def client(fake_supabase: FakeSupabase):
    """Client wired to fake supabase and a PipelineDB session.

    The background callback is patched to a no-op recorder so real FFmpeg/DB
    work never runs synchronously inside endpoint tests (TestClient runs
    BackgroundTasks to completion). Enqueued calls land in ``c._bg_calls``.
    """
    import app.api.v1.endpoints.videos as videos_endpoints

    fake_db = PipelineDB()
    background_calls = []

    app.dependency_overrides[get_supabase_client] = lambda: fake_supabase

    def fake_get_db():
        yield fake_db

    app.dependency_overrides[get_db] = fake_get_db

    original_run_processing = videos_endpoints._run_processing

    def fake_run_processing(video_id, user_id):
        background_calls.append({"video_id": video_id, "user_id": user_id})

    videos_endpoints._run_processing = fake_run_processing

    with TestClient(app) as c:
        c._fake_db = fake_db
        c._fake_supabase = fake_supabase
        c._bg_calls = background_calls
        yield c

    videos_endpoints._run_processing = original_run_processing
    app.dependency_overrides.clear()


def test_process_requires_auth(client: TestClient):
    response = client.post(f"/api/v1/videos/{uuid4()}/process")
    assert response.status_code == 401


def test_process_own_uploaded_video_returns_processing(client: TestClient):
    own = _make_processing_video()
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.post(
        f"/api/v1/videos/{own.id}/process", headers=AUTH_HEADERS
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "processing"
    assert body["id"] == str(own.id)
    # The DB record should now be marked processing.
    assert own.status == "processing"
    # Background processing was enqueued
    assert len(client._bg_calls) == 1
    assert client._bg_calls[0]["video_id"] == own.id
    assert client._bg_calls[0]["user_id"] == TEST_USER_ID


def test_process_already_processing_returns_conflict(client: TestClient):
    own = _make_processing_video(status="processing")
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.post(
        f"/api/v1/videos/{own.id}/process", headers=AUTH_HEADERS
    )
    assert response.status_code == 409


def test_process_already_completed_is_noop(client: TestClient):
    own = _make_processing_video(status="completed")
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.post(
        f"/api/v1/videos/{own.id}/process", headers=AUTH_HEADERS
    )
    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert len(client._bg_calls) == 0


def test_process_failed_video_allows_retry(client: TestClient):
    own = _make_processing_video(status="failed")
    own.processing_error = "previous failure"
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.post(
        f"/api/v1/videos/{own.id}/process", headers=AUTH_HEADERS
    )
    assert response.status_code == 200
    assert response.json()["status"] == "processing"
    assert own.processing_error is None
    assert len(client._bg_calls) == 1


def test_process_non_owner_returns_404(client: TestClient):
    own = _make_processing_video()
    own.user_id = UUID(OTHER_USER_ID)
    own.storage_url = f"{OTHER_USER_ID}/{own.id}/original/theirs.mp4"
    client._fake_db.videos = [own]
    # Simulates WHERE clause: non-owner finds nothing.
    client._fake_db.to_return = []

    response = client.post(
        f"/api/v1/videos/{own.id}/process", headers=AUTH_HEADERS
    )
    assert response.status_code == 404
    assert own.status == "uploaded"
    assert len(client._bg_calls) == 0


def test_process_video_without_storage_path_rejected(client: TestClient):
    own = _make_processing_video(has_storage=False)
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]

    response = client.post(
        f"/api/v1/videos/{own.id}/process", headers=AUTH_HEADERS
    )
    assert response.status_code == 400
    assert len(client._bg_calls) == 0


# ---------------------------------------------------------------------------
# Processing pipeline tests (using mocked ffprobe/ffmpeg/transcription)
# ---------------------------------------------------------------------------


def _mock_processing_deps(monkeypatch, probe=None, transcript="Mock transcript text"):
    """Install fakes for download, ffprobe, audio extraction, transcription."""
    monkeypatch.setattr(
        video_processing, "_probe_metadata", lambda media_path: probe or make_probe()
    )

    def fake_extract_audio(media_path, out):
        # Create the output file so os.path.exists returns True and transcribe runs.
        with open(out, "wb") as f:
            f.write(b"\x00\x00")

    monkeypatch.setattr(video_processing, "_extract_audio", fake_extract_audio)
    monkeypatch.setattr(
        video_processing, "transcribe_audio", lambda audio_path: transcript
    )
    return {"extract_called": []}


def test_successful_processing_sets_completed(monkeypatch, fake_supabase: FakeSupabase):
    """End-to-end pipeline with all mocks: metadata + transcript + row created."""
    video = _make_processing_video()
    fake_supabase.storage.bucket.download = lambda path: b"video-bytes"

    _mock_processing_deps(monkeypatch)

    db = PipelineDB(videos=[video])
    result = video_processing.process_video(
        db,
        video_id=video.id,
        user_id=TEST_USER_ID,
        supabase=fake_supabase,
    )

    assert result.status == "completed"
    assert result.duration == pytest.approx(123.42)
    assert result.width == 1920
    assert result.height == 1080
    assert result.fps == 30.0
    assert result.has_audio is True
    assert result.processed_at is not None
    assert result.processing_error is None
    # Analysis row created with the transcript
    assert len(db.analyses) == 1
    assert db.analyses[0].transcript == "Mock transcript text"
    assert db.analyses[0].video_id == video.id


def test_process_never_leaves_video_stuck_at_processing(
    monkeypatch, fake_supabase: FakeSupabase
):
    """Even on failure the video ends at failed, not processing."""
    video = _make_processing_video()
    fake_supabase.storage.bucket.download = lambda path: b"video-bytes"

    def raise_probe(media_path):
        raise video_processing.VideoProcessingError("ffprobe failure")

    monkeypatch.setattr(video_processing, "_probe_metadata", raise_probe)

    db = PipelineDB(videos=[video])
    with pytest.raises(video_processing.VideoProcessingError):
        video_processing.process_video(
            db, video_id=video.id, user_id=TEST_USER_ID, supabase=fake_supabase
        )

    assert video.status == "failed"
    assert "ffprobe failure" in (video.processing_error or "")


def test_transcription_failure_sets_failed(
    monkeypatch, fake_supabase: FakeSupabase
):
    video = _make_processing_video()
    fake_supabase.storage.bucket.download = lambda path: b"video-bytes"

    _mock_processing_deps(monkeypatch)

    monkeypatch.setattr(
        video_processing,
        "transcribe_audio",
        lambda audio_path: (_ for _ in ()).throw(
            video_processing.TranscriptionError("transcription down")
        ),
    )

    db = PipelineDB(videos=[video])
    with pytest.raises(video_processing.VideoProcessingError):
        video_processing.process_video(
            db, video_id=video.id, user_id=TEST_USER_ID, supabase=fake_supabase
        )

    assert video.status == "failed"
    assert "Transcription failed" in (video.processing_error or "")


def test_no_audio_handled_safely(monkeypatch, fake_supabase: FakeSupabase):
    video = _make_processing_video()
    fake_supabase.storage.bucket.download = lambda path: b"video-bytes"

    extract_called = []
    monkeypatch.setattr(
        video_processing,
        "_probe_metadata",
        lambda media_path: make_probe(has_audio=False),
    )
    monkeypatch.setattr(
        video_processing,
        "_extract_audio",
        lambda media_path, out: extract_called.append(out),  # noqa: ARG005
    )
    # Provide a transcript that will be used when transcribe_audio is called (it won't be called for no-audio)
    monkeypatch.setattr(
        video_processing,
        "transcribe_audio",
        lambda audio_path: "SHOULD NOT BE CALLED",
    )

    db = PipelineDB(videos=[video])
    result = video_processing.process_video(
        db, video_id=video.id, user_id=TEST_USER_ID, supabase=fake_supabase
    )

    assert result.status == "completed"
    assert result.has_audio is False
    # No audio => _extract_audio should NOT have been called
    assert extract_called == []
    # A placeholder transcript is stored
    assert db.analyses[0].transcript == "[No audio detected in this video.]"


def test_temp_files_cleaned(monkeypatch, fake_supabase: FakeSupabase):
    """Verify that the temp directory is removed after processing."""
    import os
    import tempfile

    video = _make_processing_video()
    fake_supabase.storage.bucket.download = lambda path: b"video-bytes"

    created_dirs = []
    original_mkdtemp = tempfile.mkdtemp

    def fake_mkdtemp(**kwargs):
        d = original_mkdtemp(**kwargs)
        created_dirs.append(d)
        return d

    monkeypatch.setattr(tempfile, "mkdtemp", fake_mkdtemp)
    monkeypatch.setattr(
        video_processing, "_probe_metadata", lambda media_path: make_probe()
    )
    monkeypatch.setattr(
        video_processing,
        "_extract_audio",
        lambda media_path, out: None,  # noqa: ARG005
    )
    monkeypatch.setattr(
        video_processing, "transcribe_audio", lambda audio_path: "Mock transcript"
    )

    db = PipelineDB(videos=[video])
    video_processing.process_video(
        db, video_id=video.id, user_id=TEST_USER_ID, supabase=fake_supabase
    )

    assert created_dirs, "Expected a temp dir to be created"
    for d in created_dirs:
        assert not os.path.exists(d), f"Temp dir not cleaned up: {d}"


def test_temp_files_cleaned_on_failure(
    monkeypatch, fake_supabase: FakeSupabase
):
    """Temp files must be removed even when processing fails."""
    import os
    import tempfile

    video = _make_processing_video()
    fake_supabase.storage.bucket.download = lambda path: b"video-bytes"

    created_dirs = []
    original_mkdtemp = tempfile.mkdtemp

    def fake_mkdtemp(**kwargs):
        d = original_mkdtemp(**kwargs)
        created_dirs.append(d)
        return d

    monkeypatch.setattr(tempfile, "mkdtemp", fake_mkdtemp)
    monkeypatch.setattr(
        video_processing,
        "_probe_metadata",
        lambda media_path: (_ for _ in ()).throw(
            video_processing.VideoProcessingError("ffprobe failure")
        ),
    )

    db = PipelineDB(videos=[video])
    with pytest.raises(video_processing.VideoProcessingError):
        video_processing.process_video(
            db, video_id=video.id, user_id=TEST_USER_ID, supabase=fake_supabase
        )

    assert created_dirs
    for d in created_dirs:
        assert not os.path.exists(d), f"Temp dir not cleaned up on failure: {d}"


def test_non_owner_cannot_process(monkeypatch, fake_supabase: FakeSupabase):
    """Processing another user's video raises VideoProcessingError."""
    other_video = make_video(OTHER_USER_ID, filename="theirs.mp4")
    other_video.id = uuid4()
    other_video.storage_url = f"{OTHER_USER_ID}/{other_video.id}/original/theirs.mp4"

    db = PipelineDB(videos=[other_video])
    # Simulates the ownership WHERE clause: the user's query finds nothing.
    db.to_return = []

    with pytest.raises(video_processing.VideoProcessingError):
        video_processing.process_video(
            db, video_id=other_video.id, user_id=TEST_USER_ID, supabase=fake_supabase
        )

    # Cross-user: status untouched, no analysis row created.
    assert other_video.status == "uploaded"
    assert db.analyses == []


def test_missing_storage_path_fails_cleanly(
    monkeypatch, fake_supabase: FakeSupabase
):
    video = _make_processing_video(has_storage=False)

    db = PipelineDB(videos=[video])
    with pytest.raises(video_processing.VideoProcessingError):
        video_processing.process_video(
            db, video_id=video.id, user_id=TEST_USER_ID, supabase=fake_supabase
        )

    assert video.status == "failed"
    assert "storage path" in (video.processing_error or "")


# ---------------------------------------------------------------------------
# Analysis endpoint tests
# ---------------------------------------------------------------------------


def test_get_analysis_returns_transcript(client: TestClient):
    own = _make_processing_video(status="completed")
    analysis = VideoAnalysis(
        video_id=own.id,
        transcript="Full transcript text here.",
        created_at=datetime.now(timezone.utc),
    )
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]
    client._fake_db.analyses = [analysis]

    response = client.get(f"/api/v1/videos/{own.id}/analysis", headers=AUTH_HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert body["video_id"] == str(own.id)
    assert body["transcript"] == "Full transcript text here."
    assert body["summary"] is None
    assert body["topic"] is None
    assert body["audience"] is None
    assert body["tone"] is None
    assert body["key_topics"] is None
    assert body["key_moments"] is None


def test_get_analysis_cross_user_returns_404(client: TestClient):
    own = _make_processing_video(status="completed")
    own.user_id = UUID(OTHER_USER_ID)
    own.storage_url = f"{OTHER_USER_ID}/{own.id}/original/theirs.mp4"
    analysis = VideoAnalysis(
        video_id=own.id,
        transcript="Secret transcript",
        created_at=datetime.now(timezone.utc),
    )
    client._fake_db.videos = [own]
    # Simulates WHERE clause: non-owner finds nothing for the video query.
    client._fake_db.to_return = []

    response = client.get(f"/api/v1/videos/{own.id}/analysis", headers=AUTH_HEADERS)
    assert response.status_code == 404
    assert "Secret transcript" not in response.text


def test_get_analysis_not_found_returns_404(client: TestClient):
    own = _make_processing_video(status="uploaded")
    client._fake_db.videos = [own]
    client._fake_db.to_return = [own]
    # No analysis row exists for this video.
    client._fake_db.analyses = []

    response = client.get(f"/api/v1/videos/{own.id}/analysis", headers=AUTH_HEADERS)
    assert response.status_code == 404


def test_get_analysis_requires_auth(client: TestClient):
    response = client.get(f"/api/v1/videos/{uuid4()}/analysis")
    assert response.status_code == 401


# ---------------------------------------------------------------------------
# Background callback
# ---------------------------------------------------------------------------


def test_run_processing_success(monkeypatch, fake_supabase: FakeSupabase):
    """The background callback opens a fresh session and runs the pipeline."""
    import app.api.v1.endpoints.videos as videos_endpoints

    video = _make_processing_video()

    class TrackingSession(PipelineDB):
        closed = False

        def close(self) -> None:
            self.closed = True

    fake_db = TrackingSession(videos=[video])

    monkeypatch.setattr(
        videos_endpoints, "get_supabase_client", lambda: fake_supabase
    )
    monkeypatch.setattr(videos_endpoints, "SessionLocal", lambda: fake_db)

    called = {}

    def fake_process_video(db, **kwargs):
        called["kwargs"] = kwargs
        return video

    monkeypatch.setattr(videos_endpoints, "process_video", fake_process_video)

    _run_processing(video.id, TEST_USER_ID)

    assert called["kwargs"]["video_id"] == video.id
    assert called["kwargs"]["user_id"] == TEST_USER_ID
    assert fake_db.closed is True