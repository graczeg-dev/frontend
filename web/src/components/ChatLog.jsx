/**
 * Per-chat activity report: every response broken down with timestamps, the
 * model that handled it, what it did, and token usage per task.
 */
export default function ChatLog({ chat, onClose }) {
  const entries = chat?.log || [];
  const totalTokens = entries.reduce((n, e) => n + (e.usage?.total_tokens || 0), 0);
  const totalCost = entries.reduce((n, e) => n + (e.cost?.usd || 0), 0);
  return (
    <div className="chatlog">
      <div className="budget-head">
        <b>Activity log — {chat?.title || "chat"}</b>
        <button className="foot-btn" onClick={onClose} aria-label="Close log">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
      {entries.length === 0 && <div className="budget-note">Nothing logged yet in this chat.</div>}
      {entries.map((e, i) => (
        <div key={i} className="log-entry">
          <div className="log-top">
            <span className="log-task">{e.task}</span>
            <span className="log-time">{e.at ? new Date(e.at).toLocaleTimeString() : ""}</span>
          </div>
          <div className="log-detail">
            {e.model && <span className="log-model">{e.model}</span>}
            {e.usage?.total_tokens != null && <span className="log-tokens">{e.usage.total_tokens} tokens{e.usage.prompt_tokens != null ? ` (${e.usage.prompt_tokens} in / ${e.usage.completion_tokens} out)` : ""}</span>}
            {e.cost?.metered && e.cost.usd > 0 && <span className="log-cost">${e.cost.usd.toFixed(5)}</span>}
          </div>
          {e.note && <div className="log-note">{e.note}</div>}
        </div>
      ))}
      {entries.length > 0 && (
        <div className="log-total">Total logged: <b>{totalTokens} tokens</b> across {entries.length} tasks</div>
      )}
    </div>
  );
}
