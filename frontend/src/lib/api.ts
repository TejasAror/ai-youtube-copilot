export type HealthResponse = {
  status: "ok" | "degraded";
  database: "connected" | "unavailable";
  version: string;
};

export type Profile = {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
};

export type Video = {
  id: string;
  filename: string;
  storage_url: string | null;
  status: "uploaded" | "processing" | "completed" | "failed";
  duration: string | number | null;
  width: number | null;
  height: number | null;
  fps: string | number | null;
  has_audio: boolean | null;
  processed_at: string | null;
  processing_error: string | null;
  created_at: string;
};

export type VideoAnalysis = {
  video_id: string;
  transcript: string | null;
  summary: string | null;
  topic: string | null;
  audience: string | null;
  tone: string | null;
  key_topics: unknown[] | Record<string, unknown> | null;
  key_moments: unknown[] | Record<string, unknown> | null;
  created_at: string;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_URL}/api/v1/health`, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }

  return (await response.json()) as HealthResponse;
}

/**
 * Fetch the authenticated user's profile from FastAPI using the Supabase
 * access token. FastAPI verifies the token server-side; we never send a user ID.
 */
export async function fetchProfile(accessToken: string): Promise<Profile> {
  const response = await fetch(`${API_URL}/api/v1/auth/me`, {
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`Profile request failed with status ${response.status}`);
  }

  return (await response.json()) as Profile;
}

/** Fetch the authenticated user's videos from FastAPI. */
export async function fetchVideos(accessToken: string): Promise<Video[]> {
  const response = await fetch(`${API_URL}/api/v1/videos`, {
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Could not load videos (status ${response.status})`);
  }

  return (await response.json()) as Video[];
}

/** Delete a video owned by the authenticated user. */
export async function deleteVideo(
  accessToken: string,
  videoId: string
): Promise<void> {
  const response = await fetch(`${API_URL}/api/v1/videos/${videoId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Could not delete video (status ${response.status})`);
  }
}

export type UploadVideoParams = {
  accessToken: string;
  file: File;
  /** Browser → backend progress (0-100). */
  onProgress?: (percent: number) => void;
  /**
   * Phase transitions during the upload:
   * - "uploading": bytes are being sent from the browser to the backend.
   * - "processing": the full body reached the backend; it is now storing the
   *   file (e.g. uploading to Supabase Storage). Success is NOT implied.
   */
  onStatus?: (status: "uploading" | "processing") => void;
};

export const UPLOAD_TIMEOUT_MS = 15 * 60 * 1000; // 15 min overall cap

/**
 * Upload a video to FastAPI via XMLHttpRequest so we can report real upload
 * progress from the `progress` events. Returns the created video metadata on
 * success. Rejects on network errors, timeouts, or non-2xx responses.
 */
export function uploadVideo({
  accessToken,
  file,
  onProgress,
  onStatus,
}: UploadVideoParams): Promise<Video> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("file", file);

    xhr.open("POST", `${API_URL}/api/v1/videos`);
    xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    onStatus?.("uploading");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
        // Once the browser has handed off every byte, the backend is
        // processing/storing the file — not "uploading" from the browser.
        if (percent >= 100) onStatus?.("processing");
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as Video);
        } catch {
          reject(new Error("Invalid response from server."));
        }
      } else {
        let message = `Upload failed with status ${xhr.status}`;
        try {
          const body = JSON.parse(xhr.responseText) as { detail?: string };
          if (body.detail) message = body.detail;
        } catch {
          /* keep default message */
        }
        reject(new Error(message));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.ontimeout = () =>
      reject(
        new Error(
          `Upload timed out after ${Math.round(
            UPLOAD_TIMEOUT_MS / 60000
          )} minutes. Please try again.`
        )
      );
    xhr.send(formData);
  });
}

/** Start (or retry) processing a video. Returns immediately (202 Accepted). */
export async function processVideo(
  accessToken: string,
  videoId: string
): Promise<{ id: string; status: string; message: string | null }> {
  const response = await fetch(`${API_URL}/api/v1/videos/${videoId}/process`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    let message = `Process request failed with status ${response.status}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) message = body.detail;
    } catch {
      /* keep default message */
    }
    throw new Error(message);
  }

  return (await response.json()) as {
    id: string;
    status: string;
    message: string | null;
  };
}

/** Fetch video analysis (transcript) for an owned video. */
export async function getVideoAnalysis(
  accessToken: string,
  videoId: string
): Promise<VideoAnalysis> {
  const response = await fetch(`${API_URL}/api/v1/videos/${videoId}/analysis`, {
    method: "GET",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Analysis request failed with status ${response.status}`);
  }

  return (await response.json()) as VideoAnalysis;
}
