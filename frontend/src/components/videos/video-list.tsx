"use client";

import { Film, Upload, Loader2, Eye } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useRef, useCallback } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  deleteVideo,
  fetchVideos,
  processVideo as apiProcessVideo,
  type Video,
} from "@/lib/api";
import { getBrowserClient } from "@/lib/supabase/browser";

type ListState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; videos: Video[] };

function formatDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = startOfToday.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function statusVariant(
  status: Video["status"]
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "failed":
      return "destructive";
    case "completed":
      return "default";
    case "processing":
      return "outline";
    default:
      return "secondary";
  }
}

function statusLabel(status: Video["status"]): string {
  switch (status) {
    case "uploaded":
      return "Uploaded";
    case "processing":
      return "Processing";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    default:
      return status;
  }
}

function formatDuration(dur: string | number | null): string | null {
  if (dur == null) return null;
  const totalSecs = Number(dur);
  if (Number.isNaN(totalSecs) || totalSecs < 0) return null;
  const mins = Math.floor(totalSecs / 60);
  const secs = Math.floor(totalSecs % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatResolution(width: number | null, height: number | null): string | null {
  if (width == null || height == null) return null;
  return `${width}×${height}`;
}

function formatFps(fps: string | number | null): string | null {
  if (fps == null) return null;
  const val = Number(fps);
  if (Number.isNaN(val)) return null;
  return `${val.toFixed(1)} fps`;
}

const POLL_INTERVAL_MS = 3000;

export function VideoList() {
  const [state, setState] = useState<ListState>({ kind: "loading" });
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const mountedRef = useRef(true);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  function startPolling(accessToken: string) {
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      if (!mountedRef.current) {
        stopPolling();
        return;
      }
      try {
        const videos = await fetchVideos(accessToken);
        if (!mountedRef.current) return;
        setState({ kind: "ready", videos });
        // Stop polling once no videos are still processing
        const stillProcessing = videos.some((v) => v.status === "processing");
        if (!stillProcessing) {
          stopPolling();
          setProcessingId(null);
        }
      } catch {
        // Ignore polling errors — keep the existing state.
      }
    }, POLL_INTERVAL_MS);
  }

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [stopPolling]);

  useEffect(() => {
    let cancelled = false;
    const supabase = getBrowserClient();

    async function load() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session) {
        setState({ kind: "error", message: "Not authenticated." });
        return;
      }
      try {
        const videos = await fetchVideos(session.access_token);
        if (!cancelled) {
          setState({ kind: "ready", videos });
          // Start polling if any videos are processing
          if (videos.some((v) => v.status === "processing")) {
            startPolling(session.access_token);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error ? error.message : "Could not load videos.",
          });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleProcess(video: Video) {
    if (processingId) return;
    setProcessingId(video.id);
    const supabase = getBrowserClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setProcessingId(null);
      return;
    }
    try {
      await apiProcessVideo(session.access_token, video.id);
      setState((prev) =>
        prev.kind === "ready"
          ? {
              kind: "ready",
              videos: prev.videos.map((v) =>
                v.id === video.id ? { ...v, status: "processing" as const } : v
              ),
            }
          : prev
      );
      // Start polling to track processing progress
      startPolling(session.access_token);
    } catch {
      setProcessingId(null);
    }
  }

  async function handleDelete(video: Video) {
    if (deletingId) return;
    setDeletingId(video.id);
    const supabase = getBrowserClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setDeletingId(null);
      return;
    }
    try {
      await deleteVideo(session.access_token, video.id);
      setState((prev) =>
        prev.kind === "ready"
          ? { kind: "ready", videos: prev.videos.filter((v) => v.id !== video.id) }
          : prev
      );
    } catch {
      // Keep the row; the error can be surfaced later.
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-16 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            My Videos
          </h1>
          <p className="text-muted-foreground">
            Your uploaded videos, ready for publishing.
          </p>
        </div>
        <Button asChild>
          <Link href="/videos/new">
            <Upload aria-hidden="true" />
            Upload Video
          </Link>
        </Button>
      </div>

      {state.kind === "loading" && (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}

      {state.kind === "error" && (
        <Card>
          <CardContent className="text-sm text-destructive">
            {state.message}
          </CardContent>
        </Card>
      )}

      {state.kind === "ready" && state.videos.length === 0 && (
        <Card>
          <CardHeader className="items-center text-center">
            <Film className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <CardTitle>No videos yet</CardTitle>
            <CardDescription>
              Upload your first video to start building a publishing package.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {state.kind === "ready" && state.videos.length > 0 && (
        <Card>
          <CardContent className="divide-y">
            {state.videos.map((video) => (
              <div
                key={video.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{video.filename}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(video.created_at)}
                  </p>
                  {/* Show processing metadata when completed */}
                  {video.status === "completed" && (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {formatDuration(video.duration) && (
                        <span>{formatDuration(video.duration)}</span>
                      )}
                      {formatResolution(video.width, video.height) && (
                        <span>{formatResolution(video.width, video.height)}</span>
                      )}
                      {formatFps(video.fps) && <span>{formatFps(video.fps)}</span>}
                      {video.has_audio != null && (
                        <span>
                          {video.has_audio ? "Audio" : "No audio"}
                        </span>
                      )}
                    </div>
                  )}
                  {/* Show error message when failed */}
                  {video.status === "failed" && video.processing_error && (
                    <p className="mt-1 text-xs text-destructive">
                      {video.processing_error}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={statusVariant(video.status)}>
                    {statusLabel(video.status)}
                  </Badge>
                  {(video.status === "uploaded" || video.status === "failed") && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={processingId === video.id}
                      onClick={() => handleProcess(video)}
                      aria-label={`Process ${video.filename}`}
                    >
                      {processingId === video.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        "Process Video"
                      )}
                    </Button>
                  )}
                  {video.status === "completed" && (
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/videos/${video.id}/analysis`}>
                        <Eye className="h-4 w-4" />
                        View Analysis
                      </Link>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={deletingId === video.id}
                    onClick={() => handleDelete(video)}
                    aria-label={`Delete ${video.filename}`}
                  >
                    {deletingId === video.id ? "Deleting..." : "Delete"}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
