import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import RegisterPage from "@/app/register/page";

const { getUserMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("REDIRECT_TO_DASHBOARD");
  },
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/supabase/server", () => ({
  getUser: getUserMock,
  createClient: vi.fn(),
}));

describe("Register page", () => {
  it("renders for unauthenticated visitors", async () => {
    getUserMock.mockResolvedValue(null);

    const element = await RegisterPage();
    render(element);

    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /register/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /log in/i })).toBeInTheDocument();
  });

  it("redirects authenticated users to the dashboard", async () => {
    getUserMock.mockResolvedValue({ id: "user-1", email: "a@b.com" });

    await expect(RegisterPage()).rejects.toThrow("REDIRECT_TO_DASHBOARD");
  });
});