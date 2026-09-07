import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VideoList } from "@/components/videos/video-list";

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

const baseVideo = {
  storage_url: "path",
  width: null,
  height: null,
  fps: null,
  has_audio: null,
  processed_at: null,
  processing_error: null,
};

const videos = [
  {
    id: "vid-1",
    filename: "My First Video.mp4",
    ...baseVideo,
    status: "uploaded",
    duration: null,
    created_at: "2026-09-06T12:00:00Z",
  },
  {
    id: "vid-2",
    filename: "Tutorial.mp4",
    ...baseVideo,
    status: "uploaded",
    duration: null,
    created_at: "2026-09-05T12:00:00Z",
  },
];

function completedVideo(overrides: Partial<typeof videos[number]> = {}) {
  return {
    id: "vid-3",
    filename: "Finished.mp4",
    storage_url: "path",
    status: "completed",
    duration: "125.5",
    width: 1920,
    height: 1080,
    fps: "30.0",
    has_audio: true,
    processed_at: "2026-09-06T13:00:00Z",
    processing_error: null,
    created_at: "2026-09-06T12:00:00Z",
    ...overrides,
  };
}

function processingVideo(overrides: Partial<typeof videos[number]> = {}) {
  return {
    id: "vid-4",
    filename: "Processing.mp4",
    storage_url: "path",
    status: "processing",
    duration: null,
    width: null,
    height: null,
    fps: null,
    has_audio: null,
    processed_at: null,
    processing_error: null,
    created_at: "2026-09-06T12:00:00Z",
    ...overrides,
  };
}

function failedVideo(overrides: Partial<typeof videos[number]> = {}) {
  return {
    id: "vid-5",
    filename: "Broken.mp4",
    storage_url: "path",
    status: "failed",
    duration: null,
    width: null,
    height: null,
    fps: null,
    has_audio: null,
    processed_at: null,
    processing_error: "ffprobe failure",
    created_at: "2026-09-06T12:00:00Z",
    ...overrides,
  };
}

function stubAuth() {
  authMock.getSession.mockResolvedValue({
    data: { session: { access_token: "token" } },
  });
}

describe("VideoList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubAuth();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("renders a list of the user's videos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => videos })
    );
    render(<VideoList />);

    expect(await screen.findByText("My First Video.mp4")).toBeInTheDocument();
    expect(screen.getByText("Tutorial.mp4")).toBeInTheDocument();
    expect(screen.getAllByText("Uploaded").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /upload video/i })).toBeInTheDocument();
  });

  it("shows an empty state when there are no videos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    );
    render(<VideoList />);

    expect(await screen.findByText(/no videos yet/i)).toBeInTheDocument();
  });

  it("deletes a video and removes it from the list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") {
          return Promise.resolve({ ok: true });
        }
        return Promise.resolve({ ok: true, json: async () => videos });
      })
    );
    render(<VideoList />);

    expect(await screen.findByText("My First Video.mp4")).toBeInTheDocument();
    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    fireEvent.click(deleteButtons[0]);
    await waitFor(() =>
      expect(screen.queryByText("My First Video.mp4")).not.toBeInTheDocument()
    );
    expect(screen.getByText("Tutorial.mp4")).toBeInTheDocument();
  });

  it("shows an error when videos cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 401 })
    );
    render(<VideoList />);

    expect(await screen.findByText(/could not load videos/i)).toBeInTheDocument();
  });

  it("shows a Process Video button for uploaded videos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => videos })
    );
    render(<VideoList />);

    expect(await screen.findByText("My First Video.mp4")).toBeInTheDocument();
    const processButtons = screen.getAllByRole("button", {
      name: /process/i,
    });
    expect(processButtons).toHaveLength(2);
  });

  it("does not show a Process Video button for completed videos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [completedVideo()] })
    );
    render(<VideoList />);

    expect(await screen.findByText("Finished.mp4")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /process video/i })
    ).not.toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
  });

  it("triggers the process API when clicking Process Video", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (init && init.method === "POST" && String(url).includes("/process")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ id: "vid-1", status: "processing", message: null }),
          });
        }
        return Promise.resolve({ ok: true, json: async () => videos });
      })
    );
    render(<VideoList />);

    expect(await screen.findByText("My First Video.mp4")).toBeInTheDocument();
    const processButton = screen.getAllByRole("button", {
      name: /process my first video/i,
    })[0];
    fireEvent.click(processButton);

    await waitFor(() =>
      expect(screen.getByText("Processing")).toBeInTheDocument()
    );
  });

  it("polls while a video is processing and updates to completed", async () => {
    vi.useFakeTimers();
    const processing = processingVideo();

    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve({ ok: true, json: async () => [processing] });
        }
        return Promise.resolve({
          ok: true,
          json: async () => [
            completedVideo({ id: "vid-4", filename: "Processing.mp4" }),
          ],
        });
      })
    );
    render(<VideoList />);

    // Flush the initial async load (getSession + fetchVideos).
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    expect(screen.getByText("Processing.mp4")).toBeInTheDocument();
    expect(screen.getByText("Processing")).toBeInTheDocument();

    // Advance the polling interval and flush the resulting state update.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });

    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.queryByText("Processing")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("stops polling when the video becomes failed", async () => {
    vi.useFakeTimers();
    const processing = processingVideo({ filename: "Broken.mp4", id: "vid-5" });

    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve({ ok: true, json: async () => [processing] });
        }
        return Promise.resolve({
          ok: true,
          json: async () => [
            failedVideo({ id: "vid-5", filename: "Broken.mp4" }),
          ],
        });
      })
    );
    render(<VideoList />);

    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    expect(screen.getByText("Broken.mp4")).toBeInTheDocument();
    expect(screen.getByText("Processing")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });

    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText(/ffprobe failure/)).toBeInTheDocument();
    // The Process Video button reappears (retry allowed).
    expect(
      screen.getByRole("button", { name: /process broken.mp4/i })
    ).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("shows metadata for completed videos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [completedVideo()],
      })
    );
    render(<VideoList />);

    expect(await screen.findByText("Finished.mp4")).toBeInTheDocument();
    expect(screen.getByText("2:05")).toBeInTheDocument();
    expect(screen.getByText("1920×1080")).toBeInTheDocument();
    expect(screen.getByText("30.0 fps")).toBeInTheDocument();
    expect(screen.getByText("Audio")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /view analysis/i })
    ).toBeInTheDocument();
  });
});