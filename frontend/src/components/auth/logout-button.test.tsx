import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LogoutButton } from "@/components/auth/logout-button";

const authMock = vi.hoisted(() => ({
  signOut: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: authMock }),
}));

describe("LogoutButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs out via Supabase and notifies the caller", async () => {
    authMock.signOut.mockResolvedValue({ error: null });
    const onSignedOut = vi.fn();

    render(<LogoutButton onSignedOut={onSignedOut} />);
    fireEvent.click(screen.getByRole("button", { name: /logout/i }));

    await waitFor(() => expect(authMock.signOut).toHaveBeenCalled());
    await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
  });

  it("shows a pending state while signing out", async () => {
    let resolveSignOut: () => void = () => undefined;
    authMock.signOut.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveSignOut = resolve;
      })
    );

    render(<LogoutButton />);
    fireEvent.click(screen.getByRole("button", { name: /logout/i }));

    expect(await screen.findByText(/signing out/i)).toBeInTheDocument();
    resolveSignOut();
  });
});