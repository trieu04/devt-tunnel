import { useRef } from "react";
import type { ContextView, ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { Service } from "../api";

export function recentContexts(view: ContextsView): string[] {
  const saved = new Set((view.contexts ?? []).map((item) => item.name));
  return (view.recent ?? [])
    .filter((name, index, values) => saved.has(name) && values.indexOf(name) === index)
    .slice(0, 3);
}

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
  const recent = recentContexts(view)
    .map((name) => contexts.find((item) => item.name === name))
    .filter((item): item is ContextView => !!item);
  const saved = contexts.filter((item) => item.name !== "local");
  const close = () => ref.current?.removeAttribute("open");
  const change = async (name: string) => {
    if (dirty && !window.confirm("Discard unsaved changes and switch context?")) return;
    close();
    await Service.SwitchContext(name);
  };
  const row = (item: ContextView, key: string) => (
    <button
      type="button"
      className="context-option"
      aria-current={item.name === view.active || undefined}
      key={key}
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
        <span className={`context-dot context-${active?.state || "idle"}`} aria-hidden="true" />
        <span className="context-current-label">
          <strong>{view.active === "local" ? "Local" : view.active}</strong>
          {active?.ssh && <small>{active.ssh}</small>}
        </span>
        {pending.includes(view.active) && <span className="context-prompt-badge">!</span>}
        <span aria-hidden="true">▾</span>
      </summary>
      <div className="context-menu">
        {contexts[0] && row(contexts[0], "local")}
        {recent.length > 0 && (
          <section>
            <h2>Recent</h2>
            {recent.map((item) => row(item, `recent:${item.name}`))}
          </section>
        )}
        {saved.length > 0 && (
          <section>
            <h2>Contexts</h2>
            {saved.map((item) => row(item, item.name))}
          </section>
        )}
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
