import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { Service } from "../api";

export function connectionBannerText(view: ContextsView): string {
  const item = (view.contexts ?? []).find((context) => context.name === view.active);
  switch (view.state as string) {
    case "connecting":
      return `Connecting to ${view.active}…`;
    case "prompting":
      return `${view.active} is waiting for an SSH answer.`;
    case "reconnecting":
      return `Connection to ${view.active} was lost. Reconnecting…`;
    case "unreachable":
      return item?.lastStderr || `Cannot reach ${view.active}.`;
    case "incompatible":
      return `The daemon on ${view.active} uses an incompatible API version.`;
    default:
      return "";
  }
}

export function ConnectionBanner({ view, onEdit }: { view: ContextsView; onEdit: () => void }) {
  const text = connectionBannerText(view);
  if (!text) return null;
  const item = (view.contexts ?? []).find((context) => context.name === view.active);
  const notFound = item?.lastStderr?.toLowerCase().includes("not found") || item?.lastStderr?.includes("127");
  return (
    <div className={`banner ${view.state === "unreachable" || view.state === "incompatible" ? "banner-error" : ""}`}>
      <span>{text}</span>
      {view.state === "unreachable" && <button onClick={() => void Service.SwitchContext(view.active)}>Retry</button>}
      {notFound && <button onClick={onEdit}>Edit command</button>}
    </div>
  );
}
