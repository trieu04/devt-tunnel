import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import type { Overview } from "../api";
import { AppLogo, PlusGlyph, SearchGlyph } from "../parts";
import { ContextSwitcher } from "./ContextSwitcher";

export function pendingContextNames(overview: Overview): string[] {
  return (overview.prompts ?? []).map((prompt) => {
    if (prompt.id.startsWith("ctl:") && prompt.prompt.tunnelId.startsWith("ctx:"))
      return prompt.prompt.tunnelId.slice(4);
    if (prompt.id.startsWith("ctx:")) return prompt.id.split(":")[1] ?? "";
    return "local";
  });
}

export function AppHeader({
  contexts,
  overview,
  dirty,
  tunnelsScreen,
  query,
  onQuery,
  onNavigate,
}: {
  contexts: ContextsView;
  overview: Overview;
  dirty: boolean;
  tunnelsScreen: boolean;
  query: string;
  onQuery: (query: string) => void;
  onNavigate: (screen: string, param?: string) => void;
}) {
  return (
    <header className="topbar">
      <div className="brand">
        <AppLogo />
      </div>
      <ContextSwitcher
        view={contexts}
        pending={pendingContextNames(overview)}
        dirty={dirty}
        onManage={() => onNavigate("settings", "contexts")}
      />
      {tunnelsScreen && (
        <div className="search">
          <SearchGlyph />
          <label className="sr" htmlFor="search">
            Search tunnels
          </label>
          <input
            id="search"
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search name, host or port"
          />
          <kbd>⌘K</kbd>
        </div>
      )}
      <div className="topbar-spacer" />
      {tunnelsScreen && (
        <button className="primary new-tunnel" onClick={() => onNavigate("editor")}>
          <PlusGlyph />
          New tunnel
        </button>
      )}
    </header>
  );
}
