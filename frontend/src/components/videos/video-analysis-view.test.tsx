import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VideoAnalysisView } from "@/components/videos/video-analysis-view";

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: authMock }),
}));

vi.mock("next/link", () => {
  return {
    default: ({
      href,
      children,
      ...props
    }: { href: string; children: React.ReactNode }) => (
      <a href={href} {...props}>
        {children}
      </a>
    ),
  };
});

const analysis = {
  video_id: "vid-1",
  transcript: "This is the full transcript\nwith multiple lines.",
  summary: null,
  topic: null,
  audience: null,
  tone: null,
  key_topics: null,
  key_moments: null,
  created_at: "2026-09-06T13:00:00Z",
};

function stubSession() {
  authMock.getSession.mockResolvedValue({
    data: { session: { access_token: "token" } },
  });
}

describe("VideoAnalysisView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state while fetching analysis", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    render(<VideoAnalysisView videoId="vid-1" />);

    expect(screen.getByText("Video Analysis")).toBeInTheDocument();
  });

  it("loads and displays the transcript", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => analysis })
    );
    render(<VideoAnalysisView videoId="vid-1" />);

    expect(
      await screen.findByText(/this is the full transcript/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/transcript/i).length).toBeGreaterThan(0);
  });

  it("shows an empty analysis state when transcript is null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ...analysis, transcript: null }),
      })
    );
    render(<VideoAnalysisView videoId="vid-1" />);

    expect(
      await screen.findByText(/no transcript is available/i)
    ).toBeInTheDocument();
  });

  it("shows an error state when the API call fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 404 })
    );
    render(<VideoAnalysisView videoId="vid-1" />);

    expect(
      await screen.findByText(/analysis request failed with status 404/i)
    ).toBeInTheDocument();
  });

  it("shows a link back to the video list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => analysis })
    );
    render(<VideoAnalysisView videoId="vid-1" />);

    expect(
      await screen.findByRole("link", { name: /back to videos/i })
    ).toBeInTheDocument();
  });
});