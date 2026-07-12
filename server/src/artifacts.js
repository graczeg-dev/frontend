import { writeFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIR = join(__dirname, "..", ".artifacts");

const EXT = { html: "html", svg: "svg", code: "txt", markdown: "md", text: "txt", image: "url", video: "url", audio: "mp3" };
const MIME = { html: "text/html", svg: "image/svg+xml", code: "text/plain", markdown: "text/markdown", text: "text/plain", audio: "audio/mpeg" };

async function ensureDir() { if (!existsSync(DIR)) await mkdir(DIR, { recursive: true }); }

/**
 * Save an artifact. Supports inline content (text/code/html/svg/markdown),
 * binary buffers (audio), or external URLs (image/video from a provider).
 */
export async function saveArtifact({ type, name, content, buffer, url, dataUrl, ext }) {
  await ensureDir();
  const id = nanoid(10);
  const meta = { id, type, name: name || type, createdAt: Date.now() };

  if (dataUrl) {
    meta.url = dataUrl; // inline base64 data URL (image/audio)
  } else if (url) {
    meta.url = url; // external provider asset; previewed/downloaded via its URL
  } else if (buffer) {
    const fname = `${id}.${ext || EXT[type] || "bin"}`;
    await writeFile(join(DIR, fname), buffer);
    meta.file = fname;
    meta.mime = MIME[type] || "application/octet-stream";
  } else {
    const fname = `${id}.${ext || EXT[type] || "txt"}`;
    await writeFile(join(DIR, fname), content ?? "", "utf8");
    meta.file = fname;
    meta.mime = MIME[type] || "text/plain";
    meta.content = content ?? ""; // inline so the UI can preview without a second fetch
  }
  await writeFile(join(DIR, `${id}.json`), JSON.stringify(meta), "utf8");
  return meta;
}

export async function getArtifact(id) {
  try {
    const meta = JSON.parse(await readFile(join(DIR, `${id}.json`), "utf8"));
    if (meta.file && meta.content === undefined && MIME[meta.type]?.startsWith("text")) {
      meta.content = await readFile(join(DIR, meta.file), "utf8");
    }
    return meta;
  } catch { return null; }
}

export function artifactFilePath(file) { return join(DIR, file); }
export const ARTIFACT_DIR = DIR;
