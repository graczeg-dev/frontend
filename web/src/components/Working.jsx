import { useState } from "react";

/**
 * Claude-style working indicator: shimmering status headline + a collapsible
 * live feed of activity lines ("Ran step s2", "video: processing", …) that
 * accumulate as the engine works, then settle when done.
 */
export default function Working({ headline, feed = [], done = false }) {
  const [open, setOpen] = useState(true);
  if (!headline && feed.length === 0) return null;
  return (
    <div className={`working ${done ? "settled" : ""}`}>
      <button className="working-head" onClick={() => setOpen(o => !o)}>
        <span className="working-orb" />
        <span className={done ? "working-title" : "working-title shimmer"}>
          {done ? "Worked through it" : (headline || "Working…")}
        </span>
        <svg className={`working-chev ${open ? "open" : ""}`} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      {open && feed.length > 0 && (
        <div className="working-feed">
          {feed.map((f, i) => (
            <div key={i} className="working-line" style={{ animationDelay: `${Math.min(i * 40, 400)}ms` }}>
              <span className="working-tick">{f.icon || "›"}</span>
              <span className="working-text">{f.text}</span>
              {f.detail && <span className="working-detail">{f.detail}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
