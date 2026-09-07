import { describe, expect, it } from "vitest";

import {
  MIN_PASSWORD_LENGTH,
  validateEmail,
  validateLogin,
  validatePassword,
  validateRegister,
} from "@/lib/auth-validation";

describe("validateEmail", () => {
  it("rejects empty email", () => {
    expect(validateEmail("")).toBe("Email is required");
  });

  it("rejects malformed email", () => {
    expect(validateEmail("not-an-email")).toMatch(/valid email/);
  });

  it("accepts a valid email", () => {
    expect(validateEmail("creator@example.com")).toBeUndefined();
  });
});

describe("validatePassword", () => {
  it("requires a password", () => {
    expect(validatePassword("")).toBe("Password is required");
  });

  it("enforces minimum length", () => {
    expect(validatePassword("short")).toContain(
      String(MIN_PASSWORD_LENGTH)
    );
  });

  it("accepts a valid password", () => {
    expect(validatePassword("correcthorsebatterystaple")).toBeUndefined();
  });
});

describe("validateLogin", () => {
  it("returns errors for empty fields", () => {
    const errors = validateLogin({ email: "", password: "" });
    expect(errors.email).toBeTruthy();
    expect(errors.password).toBeTruthy();
  });

  it("passes when fields are valid", () => {
    const errors = validateLogin({
      email: "creator@example.com",
      password: "correcthorsebatterystaple",
    });
    expect(Object.keys(errors)).toHaveLength(0);
  });
});

describe("validateRegister", () => {
  it("requires a name", () => {
    const errors = validateRegister({
      name: "",
      email: "creator@example.com",
      password: "correcthorsebatterystaple",
      confirmPassword: "correcthorsebatterystaple",
    });
    expect(errors.name).toBe("Name is required");
  });

  it("rejects weak passwords", () => {
    const errors = validateRegister({
      name: "Creator",
      email: "creator@example.com",
      password: "weak",
      confirmPassword: "weak",
    });
    expect(errors.password).toBeTruthy();
  });

  it("rejects mismatched confirmation", () => {
    const errors = validateRegister({
      name: "Creator",
      email: "creator@example.com",
      password: "correcthorsebatterystaple",
      confirmPassword: "differentpassword",
    });
    expect(errors.confirmPassword).toBe("Passwords do not match");
  });

  it("passes when everything is valid", () => {
    const errors = validateRegister({
      name: "Creator",
      email: "creator@example.com",
      password: "correcthorsebatterystaple",
      confirmPassword: "correcthorsebatterystaple",
    });
    expect(Object.keys(errors)).toHaveLength(0);
  });
});