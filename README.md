# AI YouTube Post-Publish Copilot

Turn finished videos into optimized YouTube publishing packages with AI.

**Status: Day 4 — Video processing (FFmpeg + transcription).** Authenticated
creators can upload finished videos (MP4, MOV, WebM), then process them to probe
metadata (duration, resolution, FPS, audio) with FFmpeg and transcribe the audio
into a `public.video_analysis` row. The video lifecycle is
`uploaded → processing → completed / failed`, with failed videos retryable. AI
summarization and YouTube publishing are intentionally **not** implemented yet —
they arrive in later phases.

## Architecture

```
              CREATOR
                 │
                 ▼
          ┌────────────┐
          │  Next.js   │   frontend/  (port 3000)
          │  Dashboard │
          │  Videos    │
          │  Upload    │
          └─────┬──────┘
                │  Authenticated
                │  Request
                ▼
          ┌────────────┐
          │  FastAPI   │   backend/   (port 8000)
          │  Auth      │
          │  Video API │   ownership + validation
          │  Health    │
          └─────┬──────┘
       ┌────────┴─────────┐
       ▼                  ▼
┌──────────────────┐ ┌──────────────────┐
│ Supabase         │ │ Supabase         │
│ PostgreSQL       │ │ Storage          │
│                  │ │                  │
│ auth.users       │ │ private videos   │
│ public.profiles  │ │ bucket           │
│ public.videos    │ │                  │
└──────────────────┘ └──────────────────┘
```

There is **no local PostgreSQL container** and **no local storage**. The
application uses the existing Supabase project for PostgreSQL, Auth, and
Storage. Docker Compose only runs the two application services (FastAPI +
Next.js).

## Stack

| Layer      | Tech                                          |
| ---------- | --------------------------------------------- |
| Frontend   | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Supabase JS |
| Backend    | Python 3.12, FastAPI, SQLAlchemy 2.x, Pydantic v2, Alembic, Supabase client |
| Database   | Supabase PostgreSQL (managed)                  |
| Auth       | Supabase Auth (email + password)               |
| Storage    | Supabase Storage (private `videos` bucket)     |
| Dev tooling| Docker Compose, pytest, Vitest, ESLint         |

## Secrets and environment variables

Credentials are **already configured** in `backend/.env` and
`frontend/.env`. Never regenerate or replace them, and never commit them
(both are git-ignored). The existing variable names are the source of truth:

### Backend (`backend/.env`) — server-side only

| Variable                    | Used for                                      |
| --------------------------- | --------------------------------------------- |
| `SUPABASE_URL`              | Supabase project URL (auth + API + Storage)   |
| `SUPABASE_PUBLISHABLE_KEY`  | Public/publishable key (publishable API key)  |
| `SUPABASE_SECRET_KEY`       | **Server secret** (auth verification + Storage admin) |
| `DATABASE_URL`              | Supabase Session Pooler connection string (SQLAlchemy/Alembic) |

`SUPABASE_SECRET_KEY` and the database password are **backend-only**. They
must never be exposed to the browser.

### Frontend (`frontend/.env`) — public-safe

| Variable                              | Used for                       |
| ------------------------------------- | ------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`            | Supabase project URL in browser |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`| Publishable key in browser     |
| `NEXT_PUBLIC_API_URL`                 | FastAPI base URL (`http://localhost:8000`) |

Only `NEXT_PUBLIC_*` (public-safe) values may live in the frontend. The
Supabase secret key and `DATABASE_URL` never appear in the frontend.

### Root (`.env`) — Docker Compose interpolation

`docker compose` reads the root `.env` for build/runtime interpolation:

| Variable                              | Used for                       |
| ------------------------------------- | ------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`            | frontend build args + runtime |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`| frontend build args + runtime |
| `NEXT_PUBLIC_API_URL`                 | frontend API URL               |

Example files (`*.env.example`) contain placeholders only.

> **Security:** No passwords or password hashes are stored by this
> application — Supabase Auth handles credentials. The backend never returns
> tokens or secrets in API responses. Uploads go to FastAPI, which streams them
> directly into the private Storage bucket using the server key; the secret
> key is never exposed to the browser.

## Database schema

Alembic manages `public.profiles` and `public.videos`. Supabase-managed tables
(`auth.users`) are **not** touched by Alembic.

### `public.profiles`

```
public.profiles
  id          uuid  PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
  email       text  UNIQUE NOT NULL
  name        text  NOT NULL
  avatar_url  text  NULL
  created_at  timestamptz NOT NULL DEFAULT now()
  updated_at  timestamptz NOT NULL DEFAULT now()
```

A `SECURITY DEFINER` trigger (`public.handle_new_user`) creates a profile row
whenever Supabase Auth inserts a new `auth.users` row.

### `public.videos`

```
public.videos
  id                uuid  PRIMARY KEY DEFAULT gen_random_uuid()
  user_id           uuid  NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE
  filename          text  NOT NULL
  storage_url       text  NULL      -- path within the private "videos" bucket
  status            text  NOT NULL  -- uploaded | processing | completed | failed
  duration          numeric NULL    -- seconds, populated by FFmpeg (Day 4)
  width             int   NULL      -- pixels, populated by FFmpeg (Day 4)
  height            int   NULL      -- pixels, populated by FFmpeg (Day 4)
  fps               numeric NULL    -- populated by FFmpeg (Day 4)
  has_audio         bool  NULL      -- populated by FFmpeg (Day 4)
  processed_at      timestamptz NULL -- set when processing completes (Day 4)
  processing_error  text  NULL      -- set when processing fails (Day 4)
  created_at        timestamptz NOT NULL DEFAULT now()
```

### `public.video_analysis`

```
public.video_analysis
  id           uuid  PRIMARY KEY DEFAULT gen_random_uuid()
  video_id     uuid  NOT NULL UNIQUE REFERENCES public.videos(id) ON DELETE CASCADE
  transcript   text  NULL      -- populated on Day 4; summarized in later phases
  summary      text  NULL      -- reserved for later phases (AI)
  topic        text  NULL      -- reserved for later phases (AI)
  audience     text  NULL      -- reserved for later phases (AI)
  tone         text  NULL      -- reserved for later phases (AI)
  key_topics   jsonb NULL      -- reserved for later phases (AI)
  key_moments  jsonb NULL      -- reserved for later phases (AI)
  created_at   timestamptz NOT NULL DEFAULT now()
```

Relationships:

```
auth.users ──▶ public.profiles ──▶ public.videos (user_id)
```

Every video belongs to the authenticated user who uploaded it. The backend
derives `user_id` from the verified Supabase access token — the client can
never supply an ownership value.

### Row Level Security

RLS is enabled on `public.videos` with four policies, all keyed to
`auth.uid() = user_id`:

| Policy                | Command | Condition        |
| --------------------- | ------- | ---------------- |
| `videos_select_own`   | SELECT  | `auth.uid() = user_id` |
| `videos_insert_own`   | INSERT  | `auth.uid() = user_id` |
| `videos_update_own`   | UPDATE  | `auth.uid() = user_id` |
| `videos_delete_own`   | DELETE  | `auth.uid() = user_id` |

There are **no** unrestricted `USING (true)` policies.

## Supabase Storage

### Bucket: `videos` (private)

- Bucket is **private** (`public = false`) — objects are never publicly
  downloadable.
- Each upload is stored under a user-isolated, collision-free path:

```
videos/
  {user_id}/
    {video_id}/
      original/
        <filename>.mp4
```

Example:

```
videos/
  1baafd12-xxxx/
    8f32abcd-xxxx/
      original/
        my-video.mp4
```

### Storage RLS

Storage RLS is enabled on `storage.objects` and locked to each user's own
directory (the first path segment must equal `auth.uid()`):

| Policy                           | Command | Scope |
| -------------------------------- | ------- | ----- |
| `videos_storage_select_own`      | SELECT  | `bucket_id='videos' AND (storage.foldername(name))[1] = auth.uid()::text` |
| `videos_storage_insert_own`      | INSERT  | same check |
| `videos_storage_update_own`      | UPDATE  | same check |
| `videos_storage_delete_own`      | DELETE  | same check |

One user can never read, write, or delete another user's stored object. The
bucket is created and its storage policies are configured idempotently by:

```bash
cd backend
python -m app.db.storage_setup
```

## API endpoints

| Endpoint                   | Auth  | Response                                        |
| -------------------------- | ----- | ----------------------------------------------- |
| `GET /health`              | None  | `{"status":"ok"}`                                |
| `GET /api/v1/health`       | None  | `{"status":"ok","database":"connected","version":"0.1.0"}` |
| `GET /`                    | None  | `{"message":...}`                                |
| `GET /api/v1/auth/me`      | Bearer token | `{"id","email","name","avatar_url"}`   |
| `POST /api/v1/videos`      | Bearer token | `201` → created video (multipart `file`) |
| `GET /api/v1/videos`       | Bearer token | `200` → list of the user's videos        |
| `GET /api/v1/videos/{id}`  | Bearer token | `200` → video; `404` if not owned        |
| `DELETE /api/v1/videos/{id}`| Bearer token | `204` → deleted (Storage + DB row)      |
| `POST /api/v1/videos/{id}/process` | Bearer token | `200` → triggers FFmpeg + transcription processing |
| `GET /api/v1/videos/{id}/analysis` | Bearer token | `200` → transcript from `video_analysis` |

### `POST /api/v1/videos`

Accepts `multipart/form-data` with a `file` field. Flow:

1. Authenticate the user (server-side token verification).
2. Validate filename/extension/MIME and size.
3. Generate a UUID for the video.
4. Create the `videos` row with `status = uploaded`.
5. Upload the bytes to the private `videos` bucket at
   `{user_id}/{video_id}/original/{filename}`.
6. Save `storage_url` as the storage path.
7. Return the created video.

Response:

```json
{
  "id": "2fa84d30-...",
  "filename": "my-video.mp4",
  "storage_url": "{user_id}/{video_id}/original/my-video.mp4",
  "status": "uploaded",
  "duration": null,
  "width": null,
  "height": null,
  "fps": null,
  "has_audio": null,
  "processed_at": null,
  "processing_error": null,
  "created_at": "2026-09-06T17:34:08Z"
}
```

### Supported formats and size limit

| Property     | Value                        |
| ------------ | ---------------------------- |
| Extensions   | `.mp4`, `.mov`, `.webm`      |
| MIME types   | `video/mp4`, `video/quicktime`, `video/webm` |
| Max size     | **50 MB**                   |

Unsupported formats return `400 Bad Request`. The 50 MB limit matches the
Supabase Storage bucket limit configured by `make storage-setup` (the storage
service rejects any higher `file_size_limit` with `413 Payload too large`, so
the app enforces 50 MB to avoid uploads that can never be stored).

### Failure handling

If the Storage upload fails after the DB row is created, the backend rolls back
and deletes the DB record so no orphan/inconsistent row remains, then returns a
`500`. It never reports success when Storage failed.

### `POST /api/v1/videos/{id}/process`

Triggers video processing in the background. Returns immediately with
`200 OK`. The processing pipeline:

1. Verifies the video belongs to the user and has a `storage_url`.
2. Sets `status = processing` and starts a background task (`BackgroundTasks`).
3. The task downloads the video from Supabase Storage to a temp directory.
4. Runs `ffprobe` to extract metadata (duration, width, height, FPS, audio).
5. Extracts 16 kHz mono WAV audio via `ffmpeg`.
6. Transcribes audio (mock provider by default; set `TRANSCRIPTION_PROVIDER=openai`
   + `OPENAI_API_KEY` to use the Whisper API).
7. Updates the `videos` row with metadata and sets `status = completed`.
8. Stores the transcript in the `video_analysis` table.
9. Cleans up the temp directory.

If `status` is already `processing`, returns `409 Conflict`. Failed videos can be
retried — the endpoint re-processes them. Completed videos return `200` with a
"video already completed" message.

### `GET /api/v1/videos/{id}/analysis`

Returns the transcript stored in `video_analysis` for the authenticated user's
video. Returns `404` if the video is not owned or no analysis row exists.

## Frontend routes

| Route          | Guard   | Purpose                                       |
| -------------- | ------- | --------------------------------------------- |
| `/`            | Public  | Landing page                                  |
| `/login`       | Public  | Supabase Auth login                           |
| `/register`    | Public  | Supabase Auth registration                    |
| `/dashboard`   | Protected | Profile + real video count + Upload button  |
| `/videos`      | Protected | Lists the user's videos with statuses, metadata, and Process/View Analysis actions |
| `/videos/new`  | Protected | Upload interface (drag & drop or browse)      |
| `/videos/{id}/analysis` | Protected | Shows the transcript for a processed video |

`/dashboard`, `/videos`, and `/videos/new` are guarded by the Next.js Proxy
(`src/proxy.ts`) and the client-side `AuthGuard`. Unauthenticated visitors are
redirected to `/login`. Upload progress uses a real `XMLHttpRequest` `progress`
event — no fake progress.

## Environment requirements

**Day 4 requires FFmpeg and ffprobe** on the backend host (or in the container).
They are installed automatically in Docker via the `backend/Dockerfile`; for
local development install them with `sudo apt install ffmpeg` (which also
provides `ffprobe`). Verify with `ffmpeg -version`.

Transcription is provider-based. By default it uses a **mock** provider that
returns a placeholder transcript so the pipeline works with no credentials. To
use the OpenAI Whisper API, set these in `backend/.env`:

```
TRANSCRIPTION_PROVIDER=openai
OPENAI_API_KEY=sk-...
```

If `TRANSCRIPTION_PROVIDER=openai` but no `OPENAI_API_KEY` is set, processing
fails and marks the video `failed` — tests never invoke a paid API.

No Storage keys beyond the existing `SUPABASE_URL` + `SUPABASE_SECRET_KEY` are
needed. The original video stays in the private bucket; the extracted WAV is
temporary and never stored.

## Database migrations

```bash
cd backend
alembic upgrade head      # apply all migrations
alembic downgrade -1      # revert the last migration
alembic current           # show the current migration
alembic history           # list migration history

# Create a new autogenerated migration (models must be registered first)
alembic revision --autogenerate -m "message"
```

Migrations run against Supabase PostgreSQL via `DATABASE_URL` and never modify
`auth.*` tables.

## Local development

### 1. Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt

alembic upgrade head                 # apply migrations
python -m app.db.storage_setup       # create the private bucket + policies (first run)
uvicorn app.main:app --reload
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

### 3. E2E check

1. Open `http://localhost:3000/register` and create an account.
2. Log in and open `http://localhost:3000/videos/new`.
3. Select a small MP4/MOV/WebM and upload.
4. Confirm the API returns `201` with `status = uploaded`.
5. Confirm the object exists in the `videos` bucket and the row in
   `public.videos`.
6. Open `http://localhost:3000/videos` — the video appears.
7. The dashboard video count reflects the real count.
8. Click **Process Video** — status changes to `Processing`, then `Completed`
   within a few seconds (the list polls every 3s).
9. Confirm metadata (duration, resolution, FPS, audio) appears under the video.
10. Click **View Analysis** — the transcript is shown.
11. Delete the video — the Storage object and DB row are removed.

## Docker development

Docker Compose runs only the application services (no local database):

```bash
cp .env.example .env                 # if not present (placeholders → real values)
docker compose up --build
```

- Frontend: `http://localhost:3000`
- Backend:  `http://localhost:8000` (health: `/api/v1/health`)

## Tests

```bash
# Backend (auth/storage mocked; health hits the real Supabase DB)
cd backend
python -m pytest -v                  # 53 tests

# Frontend
cd frontend
npm test          # Vitest (62 tests)
npm run lint      # ESLint
npm run build     # Next.js production build
```

## Troubleshooting

- **`/api/v1/health` shows `database: unavailable`** — confirm the Supabase
  `DATABASE_URL` is reachable from your network.
- **Upload returns `500 "Could not create the video record."`** — the
  migrations may not be applied; run `alembic upgrade head` and
  `python -m app.db.storage_setup`.
- **`/dashboard` or `/videos` loops to `/login`** — cookies must be enabled;
  the Proxy refreshes the session on each request.
- **Upload rejected with `400 Unsupported file type`** — only `.mp4`, `.mov`,
  and `.webm` are allowed; size must be under 50 MB.
- **Storage setup errors** — ensure `backend/.env` has `SUPABASE_URL`,
  `SUPABASE_SECRET_KEY`, and `DATABASE_URL`; the secret key must have Storage
  admin privileges.
- **Port 8000 in use** — an old backend instance may be running; stop it and
  retry.

## Day 3 scope

Implemented: `public.videos`, video upload (`POST /api/v1/videos`), list/get
owned videos, delete (with Storage cleanup), private Supabase Storage bucket +
RLS, upload progress UI, `/videos` list, `/videos/new` upload page, and a
dashboard driven by real video counts.

## Day 4 scope

Implemented: `public.video_analysis`, `videos` metadata columns (`width`,
`height`, `fps`, `has_audio`, `processed_at`, `processing_error`), FFmpeg/ffprobe
metadata probing + audio extraction, transcription (`video_processing` service),
`POST /videos/{id}/process` and `GET /videos/{id}/analysis` endpoints, background
processing via FastAPI `BackgroundTasks`, the `uploaded → processing → completed
/ failed` lifecycle with retry, Process/View Analysis UI with 3s polling, and the
analysis page.

Still **not** implemented (future phases): Gemini/AI summarization of
transcripts, YouTube API/OAuth, publishing, analytics, Redis, Celery, background
workers, payments, notifications, and AI agents.
