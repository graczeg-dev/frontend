/**
 * Renders one execution run. Driven entirely by state the App assembles from SSE
 * events. Clicking an artifact pill or a step's "open" link opens the side preview.
 */
export default function ExecPanel({ run, onOpenArtifact, onRerunStep }) {
  const { phase, plan, steps, qa, artifacts, error, streamingText } = run;
  const cls = error ? "failed" : qa ? (qa.passed ? "done" : "failed") : "";

  return (
    <div className={`exec ${cls}`}>
      <div className="exec-head">
        <span className="pulse" />
        <h4>{plan?.title || (phase === "planning" ? "Planning & self-reviewing…" : "Execution")}</h4>
        {plan && (
          <span className="exec-meta">
            <span><b>~{plan.estimate_minutes ?? "?"} min</b></span>
            <span><b>${Number(plan.estimate_cost_usd ?? 0).toFixed(2)}</b></span>
          </span>
        )}
      </div>

      {plan?.rationale && <div className="rationale">{plan.rationale}</div>}

      {plan && (
        <div className="steps">
          {plan.steps.map(s => {
            const st = steps[s.id] || { status: "pend" };
            return (
              <div key={s.id} className={`step ${st.status}`}>
                <span className="tick">
                  {st.status === "done" ? "✓" : st.status === "error" ? "!" : st.status === "blocked" ? "–" : ""}
                </span>
                <span className="lab">
                  {s.label}
                  {st.status === "error" && st.error && <span style={{ color: "var(--bad)" }}> — {st.error.kind}</span>}
                  {st.status === "blocked" && <span style={{ color: "var(--ink-faint)" }}> — {s.blocked_reason}</span>}
                </span>
                {st.artifactId && <button className="open-art" onClick={() => onOpenArtifact(st.artifactId)}>open</button>}
                {st.versions?.length > 1 && (
                  <span className="versions">
                    {st.versions.map((vid, vi) => (
                      <button key={vid} className={`ver ${vid === st.artifactId ? "cur" : ""}`} title={`Version ${vi + 1}`} onClick={() => onOpenArtifact(vid)}>v{vi + 1}</button>
                    ))}
                  </span>
                )}
                {st.status === "done" && onRerunStep && (
                  <button className="rerun-step" title="Tweak and regenerate just this step"
                    onClick={() => onRerunStep(s.id, s.label)}>redo</button>
                )}
                {st.meta?.usage?.total_tokens != null && <span className="log-tokens">{st.meta.usage.total_tokens} tok</span>}
                <span className="prov" title={st.meta?.model || s.provider}>{st.meta?.model ? st.meta.model.split("/").pop() : s.provider}</span>
              </div>
            );
          })}
        </div>
      )}

      {streamingText?.text && phase === "running" && (
        <div className="stream-preview"><div className="stream-label">writing…</div>{streamingText.text.slice(-600)}</div>
      )}

      {artifacts?.length > 0 && (
        <div className="artifact-row">
          {artifacts.map(a => (
            <button key={a.id} className="artifact-pill" onClick={() => onOpenArtifact(a.id)}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
              {a.name} <span style={{ color: "var(--ink-faint)" }}>{a.type}</span>
            </button>
          ))}
        </div>
      )}

      {qa && (
        <div className="qa-report">
          <b>QA verdict:</b> {qa.summary}
          {qa.gaps ? <><br/><b>Gaps:</b> {qa.gaps}</> : null}
        </div>
      )}

      <div className="exec-foot">
        <span>Phase: <b>{error ? "stopped" : phase}</b></span>
        {qa && <span className={`qa ${qa.passed ? "pass" : "fail"}`}>{qa.passed ? `QA passed ✓ (${qa.score}/100)` : `QA flagged (${qa.score}/100)`}</span>}
      </div>
    </div>
  );
}
