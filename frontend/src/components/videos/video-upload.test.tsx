import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VideoUpload } from "@/components/videos/video-upload";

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

function makeFile(name: string, contentType: string, size = 1024): File {
  const content = new Uint8Array(size);
  const file = new File([content], name, { type: contentType });
  return file;
}

describe("VideoUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.getSession.mockResolvedValue({
      data: { session: { access_token: "token" } },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the upload interface", () => {
    render(<VideoUpload />);
    expect(
      screen.getByText("Create Publishing Package")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/upload your finished video/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/drag your video here/i)).toBeInTheDocument();
    expect(screen.getByText(/mp4, mov, webm/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload Video" })).toBeInTheDocument();
  });

  it("shows an error for an unsupported file type", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("clip.txt", "text/plain");

    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() =>
      expect(screen.getByText(/unsupported file type/i)).toBeInTheDocument()
    );
  });

  it("shows the selected filename and size after valid file selection", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("my-video.mp4", "video/mp4", 2 * 1024 * 1024);

    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("my-video.mp4")).toBeInTheDocument();
    expect(screen.getByText("2 MB")).toBeInTheDocument();
  });

  it("shows an uploading state with progress", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("my-video.mp4", "video/mp4");
    fireEvent.change(input, { target: { files: [file] } });

    // Mock XMLHttpRequest: fire a progress event but defer completion so the
    // uploading/progress state is observable before the request resolves.
    class FakeXHR {
      status = 0;
      responseText = "";
      upload = {
        onprogress: null as null | ((e: { lengthComputable: boolean; loaded: number; total: number }) => void),
      };
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = vi.fn(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
        setTimeout(() => {
          this.status = 201;
          this.responseText = JSON.stringify({
            id: "vid-1",
            filename: "my-video.mp4",
            storage_url: "path",
            status: "uploaded",
            duration: null,
            width: null,
            height: null,
            fps: null,
            has_audio: null,
            processed_at: null,
            processing_error: null,
            created_at: "2026-01-01T00:00:00Z",
          });
          this.onload?.();
        }, 50);
      });
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR);

    fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));
    expect(await screen.findByText(/uploading to server/i)).toBeInTheDocument();
    expect(
      (document.querySelector('[role="progressbar"]') as HTMLElement)?.style
        ?.width
    ).toBe("50%");
  });

  it("shows a processing state once bytes reach the server and only reports success after the API responds", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("my-video.mp4", "video/mp4");
    fireEvent.change(input, { target: { files: [file] } });

    // Fire a 100% upload progress (body fully sent) but defer the response so
    // the "processing on server" phase is observable — 100% must NOT read as done.
    class FakeXHR {
      status = 0;
      responseText = "";
      upload = {
        onprogress: null as null | ((e: { lengthComputable: boolean; loaded: number; total: number }) => void),
      };
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      ontimeout: null | (() => void) = null;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = vi.fn(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
        setTimeout(() => {
          this.status = 201;
          this.responseText = JSON.stringify({
            id: "vid-1",
            filename: "my-video.mp4",
            storage_url: "path",
            status: "uploaded",
            duration: null,
            width: null,
            height: null,
            fps: null,
            has_audio: null,
            processed_at: null,
            processing_error: null,
            created_at: "2026-01-01T00:00:00Z",
          });
          this.onload?.();
        }, 50);
      });
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR);

    fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));

    // Bytes were handed off but the server has not responded yet.
    expect(await screen.findByText(/processing on server/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/upload complete/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar")
    ).not.toBeInTheDocument();

    // Once the API returns 201 the upload is reported as complete.
    expect(await screen.findByText(/upload complete/i)).toBeInTheDocument();
  });

  it("shows an error when the request times out instead of hanging forever", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("my-video.mp4", "video/mp4");
    fireEvent.change(input, { target: { files: [file] } });

    class FakeXHR {
      status = 0;
      responseText = "";
      upload = { onprogress: null };
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      ontimeout: null | (() => void) = null;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = vi.fn(() => {
        this.ontimeout?.();
      });
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR);

    fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));

    expect(await screen.findByText(/timed out after/i)).toBeInTheDocument();
  });

  it("shows a success state after a successful upload", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("my-video.mp4", "video/mp4");
    fireEvent.change(input, { target: { files: [file] } });

    class FakeXHR {
      status = 201;
      responseText = JSON.stringify({
        id: "vid-1",
        filename: "my-video.mp4",
        storage_url: "path",
        status: "uploaded",
        duration: null,
        width: null,
        height: null,
        fps: null,
        has_audio: null,
        processed_at: null,
        processing_error: null,
        created_at: "2026-01-01T00:00:00Z",
      });
      upload = { onprogress: null };
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = vi.fn(() => {
        this.onload?.();
      });
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR);

    fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));
    expect(await screen.findByText(/upload complete/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view all videos/i })).toBeInTheDocument();
  });

  it("shows an error state when the upload fails", async () => {
    render(<VideoUpload />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile("my-video.mp4", "video/mp4");
    fireEvent.change(input, { target: { files: [file] } });

    class FakeXHR {
      status = 500;
      responseText = JSON.stringify({ detail: "Upload failed: storage unavailable" });
      upload = { onprogress: null };
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = vi.fn(() => {
        this.onload?.();
      });
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR);

    fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));
    expect(
      await screen.findByText(/storage unavailable/i)
    ).toBeInTheDocument();
  });
});
