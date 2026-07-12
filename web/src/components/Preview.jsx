import { useEffect, useState } from "react";
import { getArtifact, artifactRawUrl } from "../lib/api.js";

/**
 * Side preview for a clicked artifact.
 * - html/svg  -> sandboxed iframe (scripts allowed for html so generated apps run)
 * - image     -> <img>
 * - audio     -> <audio controls>  (download/export works)
 * - video     -> <video controls>  (download/export works)
 * - code/md/text -> formatted <pre>
 * Export = download the raw bytes; Open = new tab.
 */
export default function Preview({ artifactId, onClose }) {
  const [art, setArt] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let live = true;
    setArt(null); setErr(null);
    getArtifact(artifactId).then(a => { if (live) (a ? setArt(a) : setErr("Artifact not found.")); });
    return () => { live = false; };
  }, [artifactId]);

  const rawUrl = artifactId ? artifactRawUrl(artifactId) : null;
  const dlUrl = artifactId ? artifactRawUrl(artifactId, true) : null;

  function body() {
    if (err) return <div className="media-pad">{err}</div>;
    if (!art) return <div className="media-pad" style={{ color: "var(--ink-faint)" }}>Loading…</div>;

    if (art.type === "html") {
      const html = art.content ?? "";
      return <iframe title={art.name} sandbox="allow-scripts allow-forms allow-pointer-lock allow-popups" srcDoc={html} />;
    }
    if (art.type === "svg") {
      return <iframe title={art.name} sandbox="" srcDoc={art.content ?? ""} />;
    }
    if (art.type === "image") {
      return <div className="media-pad"><img src={art.url || rawUrl} alt={art.name} /></div>;
    }
    if (art.type === "audio") {
      return <div className="media-pad"><audio controls src={art.url || rawUrl} /></div>;
    }
    if (art.type === "video") {
      return <div className="media-pad"><video controls src={art.url || rawUrl} /></div>;
    }
    // code / markdown / text
    return <pre>{art.content ?? ""}</pre>;
  }

  return (
    <aside className="preview">
      <div className="preview-head">
        <span className="type">{art?.type || "…"}</span>
        <span className="name">{art?.name || "Artifact"}</span>
        <button className="foot-btn" title="Close preview" onClick={onClose} aria-label="Close preview">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div className="preview-body">{body()}</div>
      <div className="preview-actions">
        {art && <a className="btn primary" href={dlUrl} download={art.name}>{art.type === "video" ? "Download video (with audio)" : art.type === "audio" ? "Download audio" : "Export / download"}</a>}
        {art && <a className="btn" href={art.url || rawUrl} target="_blank" rel="noopener noreferrer">Open in new tab</a>}
      </div>
    </aside>
  );
}
