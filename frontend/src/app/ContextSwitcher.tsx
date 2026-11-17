import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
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
  const contexts = view.contexts ?? [];
  const recent = recentContexts(view);
  const saved = contexts.filter((item) => item.name !== "local");
  const label = (name: string) => {
    const item = contexts.find((context) => context.name === name);
    const badge = pending.includes(name) ? " •" : "";
    return name === "local" ? `Local${badge}` : `${name}${item?.ssh ? ` — ${item.ssh}` : ""}${badge}`;
  };
  const change = async (value: string) => {
    if (value === "__manage") {
      onManage();
      return;
    }
    if (dirty && !window.confirm("Discard unsaved changes and switch context?")) return;
    await Service.SwitchContext(value);
  };
  return (
    <label className="context-switcher">
      <span className="sr">Active context</span>
      <select value={view.active} onChange={(event) => void change(event.target.value)}>
        <option value="local">{label("local")}</option>
        {recent.length > 0 && (
          <optgroup label="Recent">
            {recent.map((name) => (
              <option key={`recent:${name}`} value={name}>
                {label(name)}
              </option>
            ))}
          </optgroup>
        )}
        {saved.length > 0 && (
          <optgroup label="Contexts">
            {saved.map((item) => (
              <option key={item.name} value={item.name}>
                {item.state === "connected" ? "● " : "○ "}
                {label(item.name)}
              </option>
            ))}
          </optgroup>
        )}
        <option value="__manage">Manage contexts…</option>
      </select>
    </label>
  );
}
