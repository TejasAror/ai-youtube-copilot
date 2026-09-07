import type { Metadata } from "next";

import { AuthGuard } from "@/components/auth/auth-guard";
import { VideoList } from "@/components/videos/video-list";

export const metadata: Metadata = {
  title: "My Videos | AI YouTube Copilot",
};

export default function VideosPage() {
  return (
    <AuthGuard>
      <VideoList />
    </AuthGuard>
  );
}
