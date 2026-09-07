"use client";

import { CheckCircle2, Film, Loader2, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { uploadVideo } from "@/lib/api";
import { getBrowserClient } from "@/lib/supabase/browser";

const ALLOWED_EXTENSIONS = [".mp4", ".mov", ".webm"];
const MAX_SIZE_MB = 50;

type UploadState =
  | { kind: "idle" }
  | { kind: "uploading"; percent: number }
  | { kind: "processing" }
  | { kind: "success" }
  | { kind: "error"; message: string };

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function VideoUpload() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [state, setState] = useState<UploadState>({ kind: "idle" });
  const [dragActive, setDragActive] = useState(false);

  function validateFile(file: File): string | null {
    const lower = file.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!hasAllowedExt) {
      return "Unsupported file type. Please upload an MP4, MOV, or WebM file.";
    }
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      return `File exceeds the maximum upload size of ${MAX_SIZE_MB} MB.`;
    }
    return null;
  }

  function handleFile(file: File) {
    const error = validateFile(file);
    if (error) {
      setSelectedFile(null);
      setState({ kind: "error", message: error });
      return;
    }
    setSelectedFile(file);
    setState({ kind: "idle" });
  }

  function onFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) handleFile(file);
    event.target.value = "";
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  async function onUpload() {
    if (!selectedFile) return;
    setState({ kind: "uploading", percent: 0 });

    const supabase = getBrowserClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setState({ kind: "error", message: "Not authenticated." });
      return;
    }

    try {
      await uploadVideo({
        accessToken: session.access_token,
        file: selectedFile,
        onProgress: (percent) =>
          setState({ kind: "uploading", percent }),
        onStatus: (status) => {
          if (status === "processing") setState({ kind: "processing" });
        },
      });
      setState({ kind: "success" });
    } catch (error) {
      setState({
        kind: "error",
        message: error instanceof Error ? error.message : "Upload failed.",
      });
    }
  }

  const busy = state.kind === "uploading" || state.kind === "processing";

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-16 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Create Publishing Package
        </h1>
        <p className="text-muted-foreground">
          Upload your finished video to generate your publishing package.
        </p>
      </div>

      <Card>
        <CardContent className="space-y-4 py-6">
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload video area"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-12 text-center transition-colors ${
              dragActive
                ? "border-primary bg-primary/5"
                : "border-border bg-muted/20"
            }`}
          >
            <Film className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <p className="text-base font-medium">
              Drag your video here
            </p>
            <p className="text-sm text-muted-foreground">or click to browse</p>
            <input
              ref={inputRef}
              type="file"
              accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
              className="hidden"
              onChange={onFileInputChange}
            />
          </div>
          <p className="text-center text-xs text-muted-foreground">
            MP4, MOV, WebM · Max {MAX_SIZE_MB} MB
          </p>

          {selectedFile && !busy && state.kind !== "success" && (
            <div className="flex items-center justify-between rounded-lg border px-4 py-3 text-sm">
              <span className="truncate font-medium">{selectedFile.name}</span>
              <span className="ml-3 shrink-0 text-muted-foreground">
                {formatBytes(selectedFile.size)}
              </span>
            </div>
          )}

          {state.kind === "uploading" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Uploading to server...
                </span>
                <span className="text-muted-foreground">
                  {state.percent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={state.percent}
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${state.percent}%` }}
                />
              </div>
            </div>
          )}

          {state.kind === "processing" && (
            <div className="flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span className="font-medium">Processing on server...</span>
              <span className="text-xs text-muted-foreground">
                Storing your video in cloud storage.
              </span>
            </div>
          )}

          {state.kind === "success" && (
            <div className="flex items-center gap-3 rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="font-medium">Upload complete!</span>
            </div>
          )}

          {state.kind === "error" && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {state.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={onUpload}
              disabled={!selectedFile || busy || state.kind === "success"}
            >
              <Upload aria-hidden="true" />
              Upload Video
            </Button>
            {state.kind === "success" && (
              <Button type="button" variant="outline" asChild>
                <Link href="/videos">View All Videos</Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
