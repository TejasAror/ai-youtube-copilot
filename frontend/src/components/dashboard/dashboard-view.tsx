"use client";

import { Upload } from "lucide-react";
import { useEffect, useState } from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchProfile, fetchVideos, type Profile } from "@/lib/api";
import { getBrowserClient } from "@/lib/supabase/browser";
import Link from "next/link";

type DashboardViewProps = {
  onSignedOut?: () => void;
};

type ProfileState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; profile: Profile; videoCount: number };

export function DashboardView({ onSignedOut }: DashboardViewProps) {
  const [state, setState] = useState<ProfileState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const supabase = getBrowserClient();

    async function loadProfile() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;

      if (!session) {
        setState({ kind: "error", message: "Not authenticated." });
        return;
      }

      try {
        const [profile, videos] = await Promise.all([
          fetchProfile(session.access_token),
          fetchVideos(session.access_token),
        ]);
        if (!cancelled) {
          setState({ kind: "ready", profile, videoCount: videos.length });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error ? error.message : "Could not load profile.",
          });
        }
      }
    }

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="mx-auto w-full max-w-5xl space-y-8 px-4 py-16 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            AI YouTube Post-Publish Copilot
          </h1>
          <p className="text-muted-foreground">
            {state.kind === "ready"
              ? `Welcome back, ${state.profile.name || state.profile.email}.`
              : "Your publishing dashboard."}
          </p>
        </div>
        <LogoutButton onSignedOut={onSignedOut} />
      </div>

      {state.kind === "loading" && (
        <div className="space-y-4">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-4 w-80" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
      )}

      {state.kind === "error" && (
        <Card>
          <CardContent className="text-sm text-destructive">
            {state.message}
          </CardContent>
        </Card>
      )}

      {state.kind === "ready" && (
        <>
          <p className="text-sm text-muted-foreground">{state.profile.email}</p>

          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Videos</CardTitle>
                <CardDescription data-testid="video-count">
                  {state.videoCount}
                </CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Publishing Packages</CardTitle>
                <CardDescription>0</CardDescription>
              </CardHeader>
            </Card>
          </div>

          <Button type="button" asChild aria-label="Upload Video">
            <Link href="/videos/new">
              <Upload aria-hidden="true" />
              Upload Video
            </Link>
          </Button>
        </>
      )}
    </section>
  );
}
