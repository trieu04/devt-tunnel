import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import type { Overview } from "../api";
import { isActive } from "../lib/filter";
import { pendingContextNames } from "./AppHeader";
import { ContextSwitcher } from "./ContextSwitcher";

/** The bar along the bottom of every main-window screen: where the app points and what it runs. */
export function StatusBar({
  contexts,
  overview,
  dirty,
  onManageContexts,
}: {
  contexts: ContextsView;
  overview: Overview;
  dirty: boolean;
  onManageContexts: () => void;
}) {
  const running = (overview.tunnels ?? []).filter((item) => isActive(item.status.state)).length;
  const mac = navigator.platform.startsWith("Mac");
  return (
    <footer className="statusbar">
      <ContextSwitcher
        view={contexts}
        pending={pendingContextNames(overview)}
        dirty={dirty}
        onManage={onManageContexts}
      />
      <span>{running} running</span>
      <span className="status-shortcuts">
        {mac
          ? "⌘K quick launch · ⌘F filter · ⌘N new · ⌘E edit · ⌘↵ start/stop"
          : "Ctrl+K quick launch · Ctrl+F filter · Ctrl+N new · Ctrl+E edit · Ctrl+Enter start/stop"}
      </span>
    </footer>
  );
}
