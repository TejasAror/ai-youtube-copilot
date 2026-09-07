import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import VideoAnalysisPage from "@/app/videos/[id]/analysis/page";

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(() => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: authMock }),
}));

vi.mock("next/link", () => {
  return {
    default: ({ href, children }: { href: string; children: React.ReactNode }) => (
      <a href={href}>{children}</a>
    ),
  };
});

describe("/videos/[id]/analysis page", () => {
  it("renders the analysis view for authenticated users", async () => {
    authMock.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" }, access_token: "token" } },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          video_id: "vid-1",
          transcript: "Some transcript",
          summary: null,
          topic: null,
          audience: null,
          tone: null,
          key_topics: null,
          key_moments: null,
          created_at: "2026-09-06T13:00:00Z",
        }),
      })
    );

    render(
      await VideoAnalysisPage({ params: Promise.resolve({ id: "vid-1" }) })
    );

    expect(await screen.findByText("Video Analysis")).toBeInTheDocument();
  });
});