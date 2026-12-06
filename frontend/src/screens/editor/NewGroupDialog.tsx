import { FormEvent, useEffect, useId, useRef, useState } from "react";

/** Asks for the name of a group to create; the editor adds the tunnel to it. */
export function NewGroupDialog({
  open,
  onCreate,
  onCancel,
}: {
  open: boolean;
  onCreate: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const titleID = useId();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  cancelRef.current = onCancel;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    setName("");
    setError("");
    input.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busyRef.current) return;
      // The editor would read this Escape as "cancel the whole tunnel".
      event.stopImmediatePropagation();
      cancelRef.current();
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [open]);

  if (!open) return null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onCreate(name.trim());
      onCancel();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="overlay confirm-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleID} onSubmit={submit}>
        <div>
          <h1 id={titleID}>New group</h1>
          <p className="muted">Groups start and stop their tunnels together. This tunnel joins the new group.</p>
        </div>
        <label className="field">
          <span className="field-label">Group name</span>
          <input
            ref={input}
            value={name}
            placeholder="Backend stack"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !name.trim()}>
            {busy ? "Creating…" : "Create group"}
          </button>
        </div>
      </form>
    </div>
  );
}
