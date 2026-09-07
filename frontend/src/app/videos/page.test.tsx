import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import VideosPage from "@/app/videos/page";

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

describe("/videos page", () => {
  it("renders the video list header for authenticated users", async () => {
    authMock.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" }, access_token: "token" } },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    );

    render(<VideosPage />);

    expect(await screen.findByText("My Videos")).toBeInTheDocument();
  });
});
