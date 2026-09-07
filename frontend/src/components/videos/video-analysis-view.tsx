"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getVideoAnalysis, type VideoAnalysis } from "@/lib/api";
import { getBrowserClient } from "@/lib/supabase/browser";

type AnalysisState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; analysis: VideoAnalysis };

export function VideoAnalysisView({ videoId }: { videoId: string }) {
  const [state, setState] = useState<AnalysisState>({ kind: "loading" });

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
        const analysis = await getVideoAnalysis(session.access_token, videoId);
        if (!cancelled) setState({ kind: "ready", analysis });
      } catch (error) {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error ? error.message : "Could not load analysis.",
          });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [videoId]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-16 sm:px-6">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Video Analysis
          </h1>
          <p className="text-muted-foreground">
            Transcript extracted from your video.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/videos">← Back to Videos</Link>
        </Button>
      </div>

      {state.kind === "loading" && (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </CardContent>
        </Card>
      )}

      {state.kind === "error" && (
        <Card>
          <CardContent className="text-sm text-destructive">
            {state.message}
          </CardContent>
        </Card>
      )}

      {state.kind === "ready" && (
        <Card>
          <CardHeader>
            <CardTitle>Transcript</CardTitle>
            <CardDescription>
              Created {new Date(state.analysis.created_at).toLocaleString()}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {state.analysis.transcript ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed">
                {state.analysis.transcript}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                No transcript is available for this video yet.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function LoadingState() {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading analysis…</span>
        </div>
      </CardContent>
    </Card>
  );
}