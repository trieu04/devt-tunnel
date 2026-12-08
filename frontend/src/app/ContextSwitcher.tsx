import { useRef } from "react";
import type { ContextView, ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { Service } from "../api";
import { RemoteGlyph } from "../parts";

export function ContextSwitcher({
  view,
  pending,
  dirty,
  onManage,
}: {
  view: ContextsView;
  pending: string[];
  dirty: boolean;
  onManage: () => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const contexts = view.contexts ?? [];
  const active = contexts.find((item) => item.name === view.active) ?? contexts[0];
  const close = () => ref.current?.removeAttribute("open");
  const change = async (name: string) => {
    if (dirty && !window.confirm("Discard unsaved changes and switch context?")) return;
    close();
    await Service.SwitchContext(name);
  };
  const row = (item: ContextView) => (
    <button
      type="button"
      className="context-option"
      aria-current={item.name === view.active || undefined}
      key={item.name}
      onClick={() => void change(item.name)}
    >
      <span className={`context-dot context-${item.state || "idle"}`} aria-hidden="true" />
      <span className="context-option-label">
        <strong>{item.name === "local" ? "Local" : item.name}</strong>
        {item.name !== "local" && item.ssh && <small>{item.ssh}</small>}
      </span>
      {pending.includes(item.name) && <span className="context-prompt-badge">!</span>}
    </button>
  );
  return (
    <details className="context-switcher" ref={ref}>
      <summary aria-label="Active context">
        <RemoteGlyph />
        <span className={`context-dot context-${active?.state || "idle"}`} aria-hidden="true" />
        <span className="context-current-label">
          <strong>{view.active === "local" ? "Local" : view.active}</strong>
          {active?.ssh && <small>{active.ssh}</small>}
        </span>
        {pending.includes(view.active) && <span className="context-prompt-badge">!</span>}
        <span aria-hidden="true">▾</span>
      </summary>
      <div className="context-menu">
        {contexts.map(row)}
        <button
          type="button"
          className="context-manage"
          onClick={() => {
            close();
            onManage();
          }}
        >
          Manage contexts…
        </button>
      </div>
    </details>
  );
}
