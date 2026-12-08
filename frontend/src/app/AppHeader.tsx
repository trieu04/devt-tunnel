import type { Overview } from "../api";
import { AppLogo, PlusGlyph, SearchGlyph, Wordmark } from "../parts";

export function pendingContextNames(overview: Overview): string[] {
  return (overview.prompts ?? []).map((prompt) => {
    if (prompt.id.startsWith("ctl:") && prompt.prompt.tunnelId.startsWith("ctx:"))
      return prompt.prompt.tunnelId.slice(4);
    if (prompt.id.startsWith("ctx:")) return prompt.id.split(":")[1] ?? "";
    return "local";
  });
}

/** The tunnel list's header; other screens use ScreenHeader. */
export function AppHeader({
  query,
  onQuery,
  onHome,
  onNew,
}: {
  query: string;
  onQuery: (query: string) => void;
  onHome: () => void;
  onNew: () => void;
}) {
  return (
    <header className="topbar">
      <button type="button" className="logo-button brand" aria-label="devT Tunnel, home" title="Home" onClick={onHome}>
        <AppLogo />
        <Wordmark />
      </button>
      <div className="search">
        <SearchGlyph />
        <label className="sr" htmlFor="search">
          Filter tunnels
        </label>
        <input
          id="search"
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Filter by name, host or port"
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.stopPropagation();
              onQuery("");
            }
          }}
        />
        <kbd>{navigator.platform.startsWith("Mac") ? "⌘F" : "Ctrl+F"}</kbd>
      </div>
      <div className="topbar-spacer" />
      <button className="primary new-tunnel" onClick={onNew}>
        <PlusGlyph />
        New tunnel
      </button>
    </header>
  );
}
