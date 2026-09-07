import Link from "next/link";

import { HealthStatus } from "@/components/health-status";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <section className="mx-auto w-full max-w-5xl space-y-8 px-4 py-16 sm:px-6">
        <div className="space-y-3">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            AI YouTube Post-Publish Copilot
          </h1>
          <p className="max-w-2xl text-lg text-muted-foreground">
            Your AI assistant for turning finished videos into optimized
            YouTube publishing packages.
          </p>
          <div className="pt-2">
            <Button asChild>
              <Link href="/dashboard">Open Dashboard</Link>
            </Button>
          </div>
        </div>

        <HealthStatus />

        <div className="grid gap-4 text-sm text-muted-foreground sm:grid-cols-3">
          <div className="rounded-lg border p-4">
            <p className="font-medium text-foreground">Videos</p>
            <p>Upload and manage your finished content.</p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="font-medium text-foreground">AI Analysis</p>
            <p>Get titles, descriptions, tags, and more.</p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="font-medium text-foreground">Publishing</p>
            <p>Optimized for YouTube reach and SEO.</p>
          </div>
        </div>
      </section>
    </div>
  );
}