import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthGuard } from "@/components/auth/auth-guard";

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}));

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(() => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: authMock }),
}));

describe("AuthGuard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a loading state while the session resolves", async () => {
    let resolveSession!: (value: { data: { session: unknown } }) => void;
    authMock.getSession.mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      })
    );

    const { container } = render(
      <AuthGuard>
        <div>Protected content</div>
      </AuthGuard>
    );

    expect(container.querySelector(".animate-pulse")).toBeTruthy();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();

    resolveSession({ data: { session: null } });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
  });

  it("redirects unauthenticated users to /login", async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    render(
      <AuthGuard>
        <div>Protected content</div>
      </AuthGuard>
    );

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
  });

  it("renders children for authenticated sessions", async () => {
    authMock.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" }, access_token: "token" } },
    });
    render(
      <AuthGuard>
        <div>Protected content</div>
      </AuthGuard>
    );

    expect(await screen.findByText("Protected content")).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("calls a custom onUnauthenticated handler when provided", async () => {
    const onUnauthenticated = vi.fn();
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    render(
      <AuthGuard onUnauthenticated={onUnauthenticated}>
        <div>Protected content</div>
      </AuthGuard>
    );

    await waitFor(() => expect(onUnauthenticated).toHaveBeenCalled());
    expect(replaceMock).not.toHaveBeenCalled();
  });
});