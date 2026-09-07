import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RegisterForm } from "@/components/auth/register-form";

const { replaceMock, refreshMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  refreshMock: vi.fn(),
}));

const authMock = vi.hoisted(() => ({
  signUp: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, refresh: refreshMock }),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: authMock }),
}));

async function fillValidRegistration() {
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Creator" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "creator@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "correcthorsebatterystaple" },
  });
  fireEvent.change(screen.getByLabelText("Confirm Password"), {
    target: { value: "correcthorsebatterystaple" },
  });
}

describe("RegisterForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the registration form fields", () => {
    render(<RegisterForm />);
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /register/i })).toBeInTheDocument();
  });

  it("validates name, email, password, and confirmation", async () => {
    render(<RegisterForm />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "not-an-email" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });
    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "different" },
    });
    fireEvent.click(screen.getByRole("button", { name: /register/i }));

    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(screen.getByText(/valid email/i)).toBeInTheDocument();
    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/do not match/i)).toBeInTheDocument();
    expect(authMock.signUp).not.toHaveBeenCalled();
  });

  it("passes the name in user metadata and redirects on success", async () => {
    authMock.signUp.mockResolvedValue({ error: null });
    render(<RegisterForm />);
    await fillValidRegistration();
    fireEvent.click(screen.getByRole("button", { name: /register/i }));

    await waitFor(() =>
      expect(authMock.signUp).toHaveBeenCalledWith({
        email: "creator@example.com",
        password: "correcthorsebatterystaple",
        options: { data: { name: "Creator" } },
      })
    );
    expect(replaceMock).toHaveBeenCalledWith("/dashboard");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("shows the auth error for a duplicate email", async () => {
    authMock.signUp.mockResolvedValue({
      error: { message: "User already registered" },
    });
    render(<RegisterForm />);
    await fillValidRegistration();
    fireEvent.click(screen.getByRole("button", { name: /register/i }));

    expect(await screen.findByText("User already registered")).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("shows a network error message on connection failure", async () => {
    authMock.signUp.mockRejectedValue(new Error("network down"));
    render(<RegisterForm />);
    await fillValidRegistration();
    fireEvent.click(screen.getByRole("button", { name: /register/i }));

    expect(await screen.findByText(/network error/i)).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });
});