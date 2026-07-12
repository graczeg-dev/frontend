import { useState, useRef, useEffect } from "react";

/**
 * Model picker fed by the LIVE OpenRouter catalog via /api/models — never a
 * hardwired list, so new models appear as OpenRouter adds them. Searchable,
 * with an Auto option that lets the engine choose.
 */
export default function ModelPicker({ model, setModel, models, stale }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", h);
    return () => document.removeEventListener("click", h);
  }, []);

  const current = model === "auto" ? { name: "Auto" } : (models.find(m => m.id === model) || { name: model.split("/").pop() });
  const filtered = q
    ? models.filter(m => (m.name + " " + m.id).toLowerCase().includes(q.toLowerCase())).slice(0, 50)
    : models.slice(0, 50);

  return (
    <div className="mp" ref={ref}>
      <button className="mp-trigger" onClick={() => setOpen(o => !o)}>
        <span>Orchestrator: <b>{current.name}</b></span>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      {open && (
        <div className="mp-menu">
          <div className="mp-search">
            <input autoFocus placeholder={`Search ${models.length} live models…`} value={q} onChange={e => setQ(e.target.value)} />
          </div>
          {stale && <div className="mp-stale">Live list unavailable — showing fallback.</div>}
          <button className="mp-item" onClick={() => { setModel("auto"); setOpen(false); }}>
            <span className="chk">{model === "auto" ? "✓" : ""}</span>
            <span><b>Auto</b><small>Engine picks the best model per task</small></span>
          </button>
          {filtered.map(m => (
            <button key={m.id} className="mp-item" onClick={() => { setModel(m.id); setOpen(false); }}>
              <span className="chk">{model === m.id ? "✓" : ""}</span>
              <span><b>{m.name}</b><small>{m.id}{m.context ? ` · ${Math.round(m.context/1000)}k ctx` : ""}</small></span>
            </button>
          ))}
          {filtered.length === 0 && <div className="mp-stale">No models match "{q}"</div>}
        </div>
      )}
    </div>
  );
}
