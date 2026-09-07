"use client";

import { Circle } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchHealth, type HealthResponse } from "@/lib/api";

type HealthState =
  | { kind: "checking" }
  | { kind: "ok"; data: HealthResponse }
  | { kind: "error"; message: string };

function StatusPill({
  label,
  connected,
}: {
  label: string;
  connected: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Circle
        className={`h-2.5 w-2.5 fill-current ${
          connected ? "text-emerald-500" : "text-red-500"
        }`}
        aria-hidden="true"
      />
      <span className="text-sm">
        {label}:{" "}
        <span className={connected ? "text-foreground" : "text-destructive"}>
          {connected ? "Connected" : "Disconnected"}
        </span>
      </span>
    </div>
  );
}

export function HealthStatus() {
  const [state, setState] = useState<HealthState>({ kind: "checking" });

  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        const data = await fetchHealth();
        if (!cancelled) setState({ kind: "ok", data });
      } catch (error) {
        if (!cancelled) {
          setState({
            kind: "error",
            message: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-lg">System Status</CardTitle>
        <CardDescription>Live connection check: Browser → Next.js → FastAPI → PostgreSQL</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {state.kind === "checking" && (
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-40" />
          </div>
        )}

        {state.kind === "ok" && (
          <>
            <StatusPill label="Backend" connected={true} />
            <StatusPill label="Database" connected={state.data.database === "connected"} />
            <div className="pt-2">
              <Badge variant="secondary">API v{state.data.version}</Badge>
            </div>
          </>
        )}

        {state.kind === "error" && (
          <div className="text-sm text-destructive">
            Backend unreachable: {state.message}
          </div>
        )}

        <Button
          variant="outline"
          size="sm"
          onClick={() => setRefreshKey((k) => k + 1)}
        >
          Recheck
        </Button>
      </CardContent>
    </Card>
  );
}