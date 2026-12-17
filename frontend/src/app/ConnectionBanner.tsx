import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { openURL, Service } from "../api";
import { EditGlyph, ExternalGlyph, RestartGlyph } from "../parts";

const installGuide = "https://github.com/trieu04/devt-tunnel#build-from-source";

export function connectionBannerText(view: ContextsView): string {
  const item = (view.contexts ?? []).find((context) => context.name === view.active);
  if (item?.commandNotFound) return `${item.command || "devt-tunnel"} was not found on ${item.ssh}.`;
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
      return item?.lastStderr || `The daemon on ${view.active} uses an incompatible API version.`;
    default:
      return "";
  }
}

export function ConnectionBanner({ view, onEdit }: { view: ContextsView; onEdit: () => void }) {
  const text = connectionBannerText(view);
  if (!text) return null;
  const item = (view.contexts ?? []).find((context) => context.name === view.active);
  const notFound = !!item?.commandNotFound;
  return (
    <div className={`banner ${view.state === "unreachable" || view.state === "incompatible" ? "banner-error" : ""}`}>
      <span>{text}</span>
      <span className="actions">
        {notFound && (
          <button onClick={() => void openURL(installGuide)}>
            <ExternalGlyph />
            Install guide
          </button>
        )}
        {notFound && (
          <button onClick={onEdit}>
            <EditGlyph />
            Edit command
          </button>
        )}
        {view.state === "unreachable" && (
          <button onClick={() => void Service.SwitchContext(view.active)}>
            <RestartGlyph />
            Retry
          </button>
        )}
      </span>
    </div>
  );
}
