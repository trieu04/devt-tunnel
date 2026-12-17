import { useCallback, useEffect, useReducer, useState } from "react";
import { Service, onNavigation, onSettingsChanged } from "../api";
import { parseSettingsParam } from "../lib/binaries";
import { ConfirmDialog } from "../ConfirmDialog";
import { ApprovalDialog, useApprovals } from "../ApprovalDialog";
import { PromptDialog } from "../PromptDialog";
import { EditorScreen } from "../screens/EditorScreen";
import { SettingsScreen } from "../screens/SettingsScreen";
import { TunnelsScreen } from "../screens/TunnelsScreen";
import { pageGroup, type ListPage } from "../lib/filter";
import { useOverview } from "../useOverview";
import { useContexts } from "../useContexts";
import { AppHeader } from "./AppHeader";
import { ConnectionBanner } from "./ConnectionBanner";
import { StatusBar } from "./StatusBar";
import { quitDescription } from "./remote";
import { shortcutAction } from "./shortcuts";
import { CloseGlyph, RestartGlyph } from "../parts";

type Navigation = {
  screen: "tunnels" | "editor" | "profiles" | "groups" | "settings";
  param?: string;
  /** For the editor: the group page it was opened from, which a new tunnel joins. */
  group?: string;
};

export function App() {
  const { overview, refresh } = useOverview();
  const { contexts } = useContexts();
  const approvalQueue = useApprovals();
  const [nav, navigate] = useReducer((_state: Navigation, next: Navigation) => next, { screen: "tunnels" });
  const [selected, setSelected] = useState<string | null>(null);
  // A tunnel just saved from the editor: the list scrolls to it, and marks it when it is new.
  const [reveal, setReveal] = useState<{ id: string; created: boolean } | null>(null);
  const clearReveal = useCallback(() => setReveal(null), []);
  const [listPage, setListPage] = useState<ListPage>("all");
  const [query, setQuery] = useState("");
  const [update, setUpdate] = useState<{ available: boolean; latest: string; url: string } | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [quitCount, setQuitCount] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  const remote = contexts?.active !== "local";
  const requestQuit = () => {
    Service.LocalActiveCount()
      .then((count) => {
        if (count > 0) setQuitCount(count);
        else Service.Quit();
      })
      .catch(() => Service.Quit());
  };
  const go = (screen: string, param = "", group?: string) => {
    if (screen === "tunnels" && param.startsWith("select:")) setSelected(param.slice(7));
    navigate({ screen: screen as Navigation["screen"], param, group });
  };
  /** In-app navigation: a new tunnel started from a group page belongs to that group. */
  const open = (screen: string, param = "") =>
    go(screen, param, nav.screen === "tunnels" ? (pageGroup(listPage) ?? undefined) : undefined);

  // From the tray or Quick Launch, the main window's current page says nothing about intent.
  useEffect(() => onNavigation((event) => go(event.data.screen, event.data.param)), []);
  useEffect(() => {
    const check = () => {
      Service.CheckForUpdate(false)
        .then(setUpdate)
        .catch(() => undefined);
    };
    const off = onSettingsChanged(check);
    check();
    return off;
  }, []);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      const action = shortcutAction(event, navigator.platform.startsWith("Mac"));
      if (!action) return;
      const input =
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement;
      if (input && (action === "up" || action === "down")) return;
      event.preventDefault();
      if (action === "new") open("editor");
      if (action === "edit" && selected) open("editor", `edit:${selected}`);
      if (action === "paste") open("editor", "paste");
      if (action === "quick") Service.ShowQuickLaunch();
      if (action === "filter") document.getElementById("search")?.focus();
      if (action === "settings") open("settings");
      if (action === "toggle" && selected) Service.Toggle(selected).finally(refresh);
      if (action === "quit") requestQuit();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [overview, selected, refresh, nav.screen, listPage]);

  if (!overview || !contexts) return <div className="loading">Loading devt-tunnel…</div>;
  const blocked = ["connecting", "prompting", "reconnecting"].includes(contexts.state as string);
  return (
    <div className={`app ${contexts.active !== "local" ? "remote" : ""} ${blocked ? "connection-blocked" : ""}`}>
      {update?.available && !updateDismissed && (
        <div className="update-banner">
          <a href={update.url}>devT Tunnel {update.latest} is available</a>
          <button aria-label="Dismiss update notice" onClick={() => setUpdateDismissed(true)}>
            <CloseGlyph />
          </button>
        </div>
      )}
      {nav.screen === "tunnels" && (
        <AppHeader
          query={query}
          onQuery={setQuery}
          onHome={() => {
            setListPage("all");
            setQuery("");
          }}
          onNew={() => open("editor")}
        />
      )}
      <ConnectionBanner view={contexts} onEdit={() => open("settings", `contexts:${contexts.active}`)} />
      {approvalQueue.error && (
        <div className="banner banner-error" role="alert">
          Cannot load MCP approvals: {approvalQueue.error}{" "}
          <button onClick={approvalQueue.refresh}>
            <RestartGlyph />
            Retry
          </button>
        </div>
      )}
      {nav.screen === "tunnels" && (
        <TunnelsScreen
          overview={overview}
          selectedId={selected}
          onSelect={setSelected}
          onNavigate={open}
          refresh={refresh}
          page={listPage}
          onPage={setListPage}
          query={query}
          onQuery={setQuery}
          reveal={reveal}
          onRevealed={clearReveal}
          remote={remote}
          activeContext={contexts.active}
        />
      )}
      {nav.screen === "editor" && (
        <EditorScreen
          source={nav.param}
          group={nav.group}
          remote={remote}
          profiles={overview.profiles ?? []}
          groups={overview.groups ?? []}
          tunnels={(overview.tunnels ?? []).map((view) => ({ id: view.tunnel.id, name: view.tunnel.name }))}
          onNavigate={open}
          onDirtyChange={setEditorDirty}
          onDone={(id, created) => {
            if (id) {
              setSelected(id);
              setReveal({ id, created: !!created });
            }
            refresh();
            open("tunnels");
          }}
        />
      )}
      {(nav.screen === "settings" || nav.screen === "profiles" || nav.screen === "groups") && (
        <SettingsScreen
          key={`${nav.screen}:${nav.param ?? ""}`}
          overview={overview}
          initial={nav.screen === "settings" ? parseSettingsParam(nav.param).page : nav.screen}
          item={nav.screen === "settings" ? parseSettingsParam(nav.param).item : nav.param}
          onBack={() => open("tunnels")}
          refresh={refresh}
          remote={remote}
        />
      )}
      <StatusBar
        contexts={contexts}
        overview={overview}
        dirty={nav.screen === "editor" && editorDirty}
        onManageContexts={() => open("settings", "contexts")}
      />
      {!approvalQueue.approvals.length && (
        <PromptDialog
          prompts={overview.prompts ?? []}
          tunnels={overview.tunnels ?? []}
          activeContext={contexts.active}
          contexts={contexts.contexts ?? []}
        />
      )}
      <ApprovalDialog
        key={approvalQueue.approvals[0]?.id ?? "none"}
        approvals={approvalQueue.approvals}
        onDecided={approvalQueue.refresh}
      />
      <ConfirmDialog
        open={quitCount > 0}
        title="Quit devt-tunnel?"
        description={quitDescription(
          quitCount,
          (contexts.contexts ?? []).some((context) => context.name !== "local"),
        )}
        confirmLabel="Stop and quit"
        busyLabel="Quitting…"
        tone="primary"
        onCancel={() => setQuitCount(0)}
        onConfirm={() => Service.Quit()}
      />
    </div>
  );
}
