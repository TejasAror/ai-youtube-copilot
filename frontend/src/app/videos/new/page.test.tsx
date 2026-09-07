import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import NewVideoPage from "@/app/videos/new/page";

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(() => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
}));

const replaceMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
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

describe("/videos/new page", () => {
  it("renders the upload interface for authenticated users", async () => {
    authMock.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" }, access_token: "token" } },
    });

    render(<NewVideoPage />);

    expect(await screen.findByText("Create Publishing Package")).toBeInTheDocument();
    expect(screen.getByText(/drag your video here/i)).toBeInTheDocument();
  });

  it("redirects unauthenticated users to /login", async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });

    render(<NewVideoPage />);

    await vi.waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/login")
    );
  });
});
