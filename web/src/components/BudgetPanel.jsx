/**
 * Budget & safety tab. Defaults to AUTO — the AI decides what each task needs
 * and nothing is capped; your prepaid OpenRouter balance is the real backstop.
 * Set a number to dial a limit down; clear it to return to Auto. Anything set
 * is enforced server-side.
 */
function LimitRow({ label, hint, value, onChange, max, min = 1, step = 1 }) {
  const isAuto = value == null;
  return (
    <label className="budget-row">
      <span>{label}<br/><small>{hint}</small></span>
      <span className="limit-ctrl">
        <input type="number" min={min} max={max} step={step} placeholder="Auto"
          value={isAuto ? "" : value}
          onChange={e => onChange(e.target.value === "" ? null : Number(e.target.value))} />
        {!isAuto && <button className="mini" onClick={e => { e.preventDefault(); onChange(null); }}>Auto</button>}
      </span>
    </label>
  );
}

export default function BudgetPanel({ limits, setLimits, onClose }) {
  const set = (k, v) => setLimits(prev => ({ ...prev, [k]: v }));
  return (
    <div className="budget">
      <div className="budget-head">
        <b>Budget & safety</b>
        <button className="foot-btn" onClick={onClose} aria-label="Close budget panel">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>

      <div className="budget-note" style={{marginTop:14}}>
        Everything defaults to <b>Auto</b> — the AI takes what each task genuinely
        needs. Type a number to cap it; clear it to go back to Auto.
      </div>

      <LimitRow label="Max tokens per message" hint="Caps how long any single AI response can get." max={200000}
        value={limits.maxTokensPerMessage} onChange={v => set("maxTokensPerMessage", v)} />
      <LimitRow label="Max steps per execution" hint="Caps plan size so a run can't sprawl." max={50}
        value={limits.maxStepsPerExecution} onChange={v => set("maxStepsPerExecution", v)} />
      <LimitRow label="Max videos per execution" hint="Video is the expensive one." max={20}
        value={limits.maxVideoPerExecution} onChange={v => set("maxVideoPerExecution", v)} />

      <LimitRow label="Check with me above ($)" hint="Runs estimated above this ask before spending. Clear for never-ask." max={100} min={0.01} step={0.05}
        value={limits.costConfirmUsd} onChange={v => set("costConfirmUsd", v)} />

      <label className="budget-toggle">
        <input type="checkbox" checked={limits.allowVideo} onChange={e => set("allowVideo", e.target.checked)} />
        <span>Allow video generation</span>
      </label>
      <label className="budget-toggle">
        <input type="checkbox" checked={limits.allowImage} onChange={e => set("allowImage", e.target.checked)} />
        <span>Allow image generation</span>
      </label>

      <div className="budget-note">
        Any limit you set is enforced on the server, so nothing can exceed it. In
        Auto mode, your OpenRouter balance itself is the hard stop — keep
        auto-top-up off and your prepaid credit is the absolute worst case.
      </div>
    </div>
  );
}
