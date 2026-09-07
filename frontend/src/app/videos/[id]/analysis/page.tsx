import type { Metadata } from "next";

import { AuthGuard } from "@/components/auth/auth-guard";
import { VideoAnalysisView } from "@/components/videos/video-analysis-view";

export const metadata: Metadata = {
  title: "Video Analysis | AI YouTube Copilot",
};

export default async function VideoAnalysisPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AuthGuard>
      <VideoAnalysisView videoId={id} />
    </AuthGuard>
  );
}