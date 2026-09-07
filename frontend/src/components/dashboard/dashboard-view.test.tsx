import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardView } from "@/components/dashboard/dashboard-view";
import type { Profile } from "@/lib/api";

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: authMock }),
}));

const profile: Profile = {
  id: "user-1",
  email: "creator@example.com",
  name: "Creator",
  avatar_url: null,
};

describe("DashboardView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state while fetching the profile", async () => {
    let resolveSession!: (value: {
      data: { session: unknown };
    }) => void;
    authMock.getSession.mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      })
    );

    render(<DashboardView />);

    expect(screen.getByText(/your publishing dashboard/i)).toBeInTheDocument();
    expect(screen.queryByText(/welcome back/i)).not.toBeInTheDocument();

    resolveSession({ data: { session: null } });
    await waitFor(() =>
      expect(screen.getByText("Not authenticated.")).toBeInTheDocument()
    );
  });

  it("renders the authenticated dashboard with the user's profile", async () => {
    authMock.getSession.mockResolvedValue({
      data: {
        session: {
          access_token: "access-token",
          user: { id: "user-1", email: "creator@example.com" },
        },
      },
    });
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/v1/videos")) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => profile,
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DashboardView />);

    expect(await screen.findByText(/welcome back, creator/i)).toBeInTheDocument();
    expect(screen.getAllByText("creator@example.com").length).toBeGreaterThan(0);
    expect(screen.getByText("Videos")).toBeInTheDocument();
    expect(screen.getByText("Publishing Packages")).toBeInTheDocument();
    expect(screen.getByTestId("video-count").textContent).toBe("0");
    expect(
      screen.getByRole("link", { name: /upload video/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /logout/i })).toBeInTheDocument();
  });

  it("shows an error when the profile request fails", async () => {
    authMock.getSession.mockResolvedValue({
      data: {
        session: {
          access_token: "access-token",
          user: { id: "user-1", email: "creator@example.com" },
        },
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 401 })
    );

    render(<DashboardView />);

    expect(await screen.findByText(/profile request failed/i)).toBeInTheDocument();
    expect(screen.queryByText(/welcome back/i)).not.toBeInTheDocument();
  });
});