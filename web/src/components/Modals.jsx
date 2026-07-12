import { useState, useEffect, useRef } from "react";

/**
 * In-app modal dialogs. Replaces window.prompt/confirm, which look like browser
 * chrome, can be blocked, and break the product's feel.
 *
 * Usage: <PromptModal open title label value onSubmit onCancel />
 */
export function PromptModal({ open, title, message, label, defaultValue = "", placeholder = "", submitText = "Save", onSubmit, onCancel }) {
  const [value, setValue] = useState(defaultValue);
  const inputRef = useRef(null);

  useEffect(() => { if (open) setValue(defaultValue); }, [open, defaultValue]);
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 40); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onCancel?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="scrim" onClick={onCancel}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>{title}</h3>
        {message && <p>{message}</p>}
        {label && <div className="field-label">{label}</div>}
        <input
          ref={inputRef}
          value={value}
          placeholder={placeholder}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") onSubmit?.(value); }}
        />
        <div className="row">
          <button className="btn primary" style={{ flex: 1 }} onClick={() => onSubmit?.(value)}>{submitText}</button>
          <button className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, message, confirmText = "Confirm", danger = false, onConfirm, onCancel }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onCancel?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="scrim" onClick={onCancel}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>{title}</h3>
        {message && <p>{message}</p>}
        <div className="row">
          <button className={`btn ${danger ? "danger" : "primary"}`} style={{ flex: 1 }} onClick={onConfirm}>{confirmText}</button>
          <button className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
