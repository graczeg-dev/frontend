/**
 * One modal for all provider failures. Shows the friendly message big, with the
 * exact technical reason (kind, provider, status, raw message) tucked into an
 * expandable <details> so you can diagnose without it shouting at normal users.
 */
export default function ErrorModal({ error, onClose, onOpenKeys }) {
  if (!error) return null;
  const isCredits = error.kind === "no_credits";
  const isConfig = error.kind === "not_configured";
  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>
          {isCredits ? <>Out of <span className="em">credits</span></>
            : isConfig ? <>Provider <span className="em">not set up</span></>
            : <>Something <span className="em">went wrong</span></>}
        </h3>
        <p>{error.friendly || "Something didn't go through that time. It's not your fault — let's try again."}</p>

        <div className="row">
          {isCredits && <a className="btn primary" href="https://openrouter.ai/credits" target="_blank" rel="noopener noreferrer">Add credits</a>}
          {(error.kind === "auth") && <button className="btn primary" onClick={onOpenKeys}>Check keys</button>}
          <button className="btn" onClick={onClose}>Close</button>
        </div>

        <details className="tech">
          <summary>Technical details (for diagnosis)</summary>
          <pre>{[
            `kind:     ${error.kind}`,
            error.provider ? `provider: ${error.provider}` : null,
            error.status != null ? `status:   ${error.status}` : null,
            `message:  ${error.technical || error.message || "(none)"}`,
          ].filter(Boolean).join("\n")}</pre>
        </details>

        {isConfig && <div className="note">Add the missing key to <code>server/.env</code> and restart the server. The engine plans honestly around providers that aren't configured rather than faking their output.</div>}
      </div>
    </div>
  );
}
