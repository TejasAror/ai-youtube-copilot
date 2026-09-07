import type { Metadata } from "next";

import { AuthGuard } from "@/components/auth/auth-guard";
import { VideoUpload } from "@/components/videos/video-upload";

export const metadata: Metadata = {
  title: "Upload Video | AI YouTube Copilot",
};

export default function NewVideoPage() {
  return (
    <AuthGuard>
      <VideoUpload />
    </AuthGuard>
  );
}
