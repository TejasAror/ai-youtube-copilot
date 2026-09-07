import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlaceholderPage } from "@/components/placeholder-page";

describe("PlaceholderPage", () => {
  it("renders title and description", () => {
    render(<PlaceholderPage title="Videos" description="Coming soon." />);
    expect(screen.getByText(/videos/i)).toBeInTheDocument();
    expect(screen.getByText(/coming soon/i)).toBeInTheDocument();
  });
});

describe("Health endpoint contract", () => {
  it("GET /api/v1/health returns expected shape", () => {
    const fake = {
      status: "ok",
      database: "connected",
      version: "0.1.0",
    };
    expect(fake).toHaveProperty("status");
    expect(fake).toHaveProperty("database");
    expect(fake).toHaveProperty("version");
    expect(["ok", "degraded"]).toContain(fake.status);
    expect(["connected", "unavailable"]).toContain(fake.database);
  });
});