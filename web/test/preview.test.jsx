import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import Preview from "../src/components/Preview.jsx";

vi.mock("../src/lib/api.js", () => ({
  getArtifact: vi.fn(),
  artifactRawUrl: (id, dl) => `/api/artifacts/${id}/raw${dl ? "?download=1" : ""}`,
}));
import { getArtifact } from "../src/lib/api.js";

describe("Preview", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders code artifacts as preformatted text with an export link", async () => {
    getArtifact.mockResolvedValue({ id: "a1", type: "code", name: "script.js", content: "const x = 1;" });
    render(<Preview artifactId="a1" onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText("const x = 1;")).toBeTruthy());
    const exp = screen.getByText("Export / download");
    expect(exp.getAttribute("href")).toContain("download=1");
  });

  it("renders html artifacts inside a sandboxed iframe", async () => {
    getArtifact.mockResolvedValue({ id: "a2", type: "html", name: "page.html", content: "<h1>Hi</h1>" });
    const { container } = render(<Preview artifactId="a2" onClose={() => {}} />);
    await waitFor(() => expect(container.querySelector("iframe")).toBeTruthy());
    const iframe = container.querySelector("iframe");
    expect(iframe.getAttribute("sandbox")).toContain("allow-scripts");
  });

  it("renders audio artifacts with a player", async () => {
    getArtifact.mockResolvedValue({ id: "a3", type: "audio", name: "voice.mp3" });
    const { container } = render(<Preview artifactId="a3" onClose={() => {}} />);
    await waitFor(() => expect(container.querySelector("audio")).toBeTruthy());
  });
});
