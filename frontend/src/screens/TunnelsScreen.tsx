import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ONLY_LOCAL_TITLE } from "../app/remote";
import { Overview, Service, TunnelView, onLogsAppended, openURL } from "../api";
import type { LocalForward } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { AgentBadge, EphemeralTag } from "../AgentBadge";
import { AnsiText } from "../AnsiText";
import { SaveTunnelDialog } from "../SaveTunnelDialog";
import { binariesParam } from "../lib/binaries";
import { applyLogUpdate } from "../lib/logs";
import { commandSummary, fitCount } from "../lib/summary";
import { ListPage, ViewFilter, filterTunnels, inGroup, isActive, matchesSearch, pageGroup } from "../lib/filter";
import {
  ChevronGlyph,
  CloseGlyph,
  CodeBlock,
  CopyGlyph,
  DiagonalCollapseGlyph,
  DiagonalExpandGlyph,
  DownloadGlyph,
  DuplicateGlyph,
  EditGlyph,
  ExpandGlyph,
  ExternalGlyph,
  ForwardGlyph,
  HoverTip,
  LockGlyph,
  MoreVerticalGlyph,
  OpenFolderGlyph,
  PasteGlyph,
  PlayGlyph,
  PlusGlyph,
  RestartGlyph,
  SettingsGlyph,
  StarGlyph,
  StateBadge,
  StopGlyph,
  TrashGlyph,
} from "../parts";

export function TunnelsScreen({
  overview,
  selectedId,
  onSelect,
  onNavigate,
  refresh,
  page: requestedPage,
  onPage,
  query,
  onQuery,
  reveal = null,
  onRevealed,
  remote,
  activeContext,
}: {
  overview: Overview;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onNavigate: (screen: string, param?: string) => void;
  refresh: () => void;
  page: ListPage;
  onPage: (page: ListPage) => void;
  query: string;
  onQuery?: (query: string) => void;
  /** A tunnel just saved: once the overview has it, it is shown, selected and scrolled to. */
  reveal?: { id: string; created: boolean } | null;
  onRevealed?: () => void;
  remote: boolean;
  activeContext: string;
}) {
  const [saving, setSaving] = useState<TunnelView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Record<string, "start" | "stop">>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [localForwards, setLocalForwards] = useState<Record<string, LocalForward>>({});
  const [forwardToast, setForwardToast] = useState<LocalForward | null>(null);
  const [now, setNow] = useState(Date.now());
  // The row to bring into view, and whether to mark it as new for a moment.
  const [spotlight, setSpotlight] = useState<{ id: string; flash: boolean } | null>(null);
  const [sshInfo, setSSHInfo] = useState<{ path: string; hosts: { alias: string }[] }>({
    path: "~/.ssh/config",
    hosts: [],
  });
  const tunnels = overview.tunnels ?? [];
  const { history: urlHistory, remove: removeURL } = useURLHistory(tunnels, activeContext);
  const profiles = overview.profiles ?? [];
  const groups = overview.groups ?? [];
  const profileNames = useMemo(() => new Map(profiles.map((profile) => [profile.id, profile.name])), [profiles]);
  const groupNames = useMemo(() => new Map(groups.map((group) => [group.id, group.name])), [groups]);
  // A group deleted elsewhere must not leave the list on a page that no longer exists.
  const requestedGroup = pageGroup(requestedPage);
  const page: ListPage = requestedGroup !== null && !groupNames.has(requestedGroup) ? "all" : requestedPage;
  const group = pageGroup(page);
  const view: ViewFilter = group === null ? (page as ViewFilter) : "all";
  const members = tunnels.filter((item) => inGroup(item, group));
  const visible = useMemo(() => filterTunnels(tunnels, { query, view, group }), [tunnels, query, view, group]);
  const selected = visible.find((item) => item.tunnel.id === selectedId) ?? visible[0] ?? null;
  const running = tunnels.filter((item) => isActive(item.status.state)).length;
  const favorites = tunnels.filter((item) => item.tunnel.favorite).length;

  useEffect(() => {
    if (page !== requestedPage) onPage(page);
  }, [page, requestedPage, onPage]);
  const revealTarget = reveal ? tunnels.find((item) => item.tunnel.id === reveal.id) : undefined;
  useEffect(() => {
    // Until the saved tunnel shows, keep its id selected rather than falling back to the first row.
    if (reveal) return;
    if ((selected?.tunnel.id ?? null) !== selectedId) onSelect(selected?.tunnel.id ?? null);
  }, [selectedId, selected, onSelect, reveal]);
  useEffect(() => {
    if (!reveal || !revealTarget) return;
    if (!visible.some((item) => item.tunnel.id === reveal.id)) {
      // Hidden by the search or the page: widen the list, then this runs again with it shown.
      const searchHides = !!query && !matchesSearch(revealTarget, query) && !!onQuery;
      const pageHides = filterTunnels([revealTarget], { query: "", view, group }).length === 0;
      if (searchHides) onQuery("");
      if (pageHides) onPage("all");
      if (!searchHides && !pageHides) onRevealed?.();
      return;
    }
    onSelect(reveal.id);
    setSpotlight({ id: reveal.id, flash: reveal.created });
    onRevealed?.();
  }, [reveal, revealTarget, visible, query, view, group, onQuery, onPage, onSelect, onRevealed]);
  useEffect(() => {
    // The overview may never report it, such as after a failed refresh.
    if (!reveal) return;
    const timer = window.setTimeout(() => onRevealed?.(), 5000);
    return () => clearTimeout(timer);
  }, [reveal, onRevealed]);
  useEffect(() => {
    if (!spotlight) return;
    const timer = window.setTimeout(() => setSpotlight(null), 2400);
    return () => clearTimeout(timer);
  }, [spotlight]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    Service.SSHHosts("")
      .then((result) => setSSHInfo({ path: result.configPath || "~/.ssh/config", hosts: result.hosts ?? [] }))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const moveSelection = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      )
        return;
      event.preventDefault();
      const current = visible.findIndex((item) => item.tunnel.id === selected?.tunnel.id);
      const next = Math.max(0, Math.min(visible.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)));
      onSelect(visible[next]?.tunnel.id ?? null);
    };
    window.addEventListener("keydown", moveSelection);
    return () => window.removeEventListener("keydown", moveSelection);
  }, [visible, selected, onSelect]);

  const forwardToLocal = async (tunnelID: string, listen: string) => {
    const key = `${tunnelID}\u0000${listen}`;
    const existing = localForwards[key];
    if (existing) {
      const href = localWebURL(existing.listen);
      if (href) await openURL(href);
      return;
    }
    setError("");
    try {
      const result = await Service.ForwardToLocal(tunnelID, endpointOf(listen));
      setLocalForwards((current) => ({ ...current, [key]: result }));
      setForwardToast(result);
    } catch (reason) {
      setError(String(reason));
    }
  };
  /** Group and other list-wide actions report in the banner. */
  const run = (operation: Promise<unknown>) => {
    setError("");
    operation.catch((reason) => setError(String(reason))).finally(refresh);
  };
  /** Start or stop one tunnel: the row shows progress and its own error. */
  const toggle = (item: TunnelView) => {
    const id = item.tunnel.id;
    if (pending[id]) return;
    setPending((current) => ({ ...current, [id]: isActive(item.status.state) ? "stop" : "start" }));
    setActionErrors(({ [id]: _cleared, ...rest }) => rest);
    Service.Toggle(id)
      .catch((reason) => setActionErrors((current) => ({ ...current, [id]: String(reason) })))
      .finally(() => {
        setPending(({ [id]: _done, ...rest }) => rest);
        refresh();
      });
  };
  const activeGroup = groups.find((item) => item.id === group);
  const membersRunning = members.filter((item) => isActive(item.status.state)).length;
  const viewCounts: Record<ViewFilter, number> = { all: tunnels.length, running, favorites };

  return (
    <div className="tunnels-layout">
      <div aria-live="polite">
        {forwardToast && (
          <div className="banner">
            <span>Forwarded to Local at {forwardToast.listen}.</span>
            <span className="actions">
              <button
                onClick={() => {
                  const href = localWebURL(forwardToast.listen);
                  if (href) void openURL(href);
                }}
              >
                <ExternalGlyph />
                Open
              </button>
              <button aria-label="Dismiss forwarded endpoint" onClick={() => setForwardToast(null)}>
                <CloseGlyph />
              </button>
            </span>
          </div>
        )}
        {overview.configError && <div className="banner banner-error">{overview.configError}</div>}
        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              <CloseGlyph />
            </button>
          </div>
        )}
      </div>
      <div className="body tunnel-workspace">
        <nav className="sidebar" aria-label="Tunnel pages">
          <div className="sidebar-group">
            <h2>View</h2>
            {(["all", "running", "favorites"] as ViewFilter[]).map((value) => (
              <button
                className="nav"
                key={value}
                aria-current={page === value ? "page" : undefined}
                onClick={() => onPage(value)}
              >
                <span>{capitalize(value)}</span>
                <span className="nav-count">{viewCounts[value]}</span>
              </button>
            ))}
          </div>
          <div className="sidebar-group">
            <div className="sidebar-heading">
              <h2>Groups</h2>
              <button className="sidebar-add" aria-label="New group" onClick={() => onNavigate("groups", "new")}>
                <PlusGlyph />
              </button>
            </div>
            {groups.map((item) => (
              <GroupNav
                key={item.id}
                name={item.name}
                members={tunnels.filter((view) => inGroup(view, item.id))}
                current={group === item.id}
                onOpen={() => onPage(`group:${item.id}`)}
                onStart={() => run(Service.StartGroup(item.id))}
                onStop={() => run(Service.StopGroup(item.id))}
              />
            ))}
            {groups.length === 0 && (
              <button className="nav nav-hint" onClick={() => onNavigate("groups", "new")}>
                <span>Group tunnels to start them together</span>
              </button>
            )}
          </div>
          <div className="sidebar-manage">
            <button className="nav" onClick={() => onNavigate("settings")}>
              <span>
                <SettingsGlyph />
                Settings
              </span>
            </button>
          </div>
        </nav>
        <main className="tunnel-list" role="list">
          <div className="list-heading">
            <div className="list-title">
              {activeGroup && <span className="eyebrow">Group</span>}
              <h1>{activeGroup?.name ?? PAGE_TITLES[view]}</h1>
              {activeGroup?.description && <p className="muted">{activeGroup.description}</p>}
              <span className="list-summary">
                {activeGroup
                  ? `${members.length} ${members.length === 1 ? "tunnel" : "tunnels"} · ${membersRunning} running`
                  : `${visible.length} shown · ${running} running`}
                {query ? ` · filtered by “${query}”` : ""}
              </span>
            </div>
            {activeGroup && (
              <div className="actions">
                {membersRunning < members.length && (
                  <button className="primary" onClick={() => run(Service.StartGroup(activeGroup.id))}>
                    <PlayGlyph />
                    Start all
                  </button>
                )}
                {membersRunning > 0 && (
                  <button onClick={() => run(Service.StopGroup(activeGroup.id))}>
                    <StopGlyph />
                    Stop all
                  </button>
                )}
                <button onClick={() => onNavigate("groups", activeGroup.id)}>
                  <EditGlyph />
                  Edit group
                </button>
              </div>
            )}
          </div>
          {visible.length === 0 ? (
            <Empty
              query={query}
              hasTunnels={tunnels.length > 0}
              view={view}
              group={activeGroup && members.length === 0 ? activeGroup : undefined}
              matchingHost={
                sshInfo.hosts.find((host) => host.alias.toLowerCase().includes(query.trim().toLowerCase()))?.alias
              }
              onNavigate={onNavigate}
              onShowAll={() => onPage("all")}
            />
          ) : (
            visible.map((item) => (
              <TunnelRow
                key={item.tunnel.id}
                view={item}
                selected={selected?.tunnel.id === item.tunnel.id}
                spotlight={spotlight?.id === item.tunnel.id ? spotlight : undefined}
                profileNames={profileNames}
                groupNames={groupNames}
                hideGroup={group}
                now={now}
                pending={pending[item.tunnel.id]}
                urlHistory={urlHistory[item.tunnel.id]}
                onRemoveURL={(url) => removeURL(item.tunnel.id, url)}
                actionError={actionErrors[item.tunnel.id]}
                onDismissError={() => setActionErrors(({ [item.tunnel.id]: _gone, ...rest }) => rest)}
                onSelect={() => onSelect(item.tunnel.id)}
                onToggle={() => toggle(item)}
                onFavorite={() => run(Service.SetFavorite(item.tunnel.id, !item.tunnel.favorite))}
                onVault={() => onNavigate("settings", "vault")}
                onEdit={() => onNavigate("editor", `edit:${item.tunnel.id}`)}
                remote={remote}
                activeContext={activeContext}
                localForwards={localForwards}
                onForwardToLocal={forwardToLocal}
              />
            ))
          )}
        </main>
        {selected && (
          <Detail
            view={selected}
            profileNames={profileNames}
            groupNames={groupNames}
            now={now}
            pending={pending[selected.tunnel.id]}
            onNavigate={onNavigate}
            onToggle={() => toggle(selected)}
            run={run}
            onSave={() => setSaving(selected)}
            remote={remote}
          />
        )}
      </div>
      {saving && (
        <SaveTunnelDialog key={saving.tunnel.id} view={saving} onClose={() => setSaving(null)} onSaved={refresh} />
      )}
    </div>
  );
}

const URL_HISTORY_LIMIT = 10;

/**
 * The URLs each command tunnel printed, newest first, kept across runs and app restarts.
 * Per context, since tunnel ids are only unique within one daemon.
 */
function useURLHistory(tunnels: TunnelView[], context: string) {
  const key = `devt-tunnel.url-history.${context}`;
  const read = (): Record<string, string[]> => {
    try {
      return JSON.parse(window.localStorage.getItem(key) || "{}");
    } catch {
      return {};
    }
  };
  const [history, setHistory] = useState<Record<string, string[]>>(read);
  // The address last recorded per tunnel: a URL removed by the person comes back only with a new run.
  const seen = useRef<Record<string, string>>({});
  const save = (next: Record<string, string[]>) => {
    setHistory(next);
    window.localStorage.setItem(key, JSON.stringify(next));
  };
  useEffect(() => {
    seen.current = {};
    setHistory(read());
  }, [key]);
  useEffect(() => {
    let next = history;
    for (const item of tunnels) {
      const id = item.tunnel.id;
      const address = item.tunnel.type === "command" && item.status.state === "running" ? item.status.address : "";
      if (!address || seen.current[id] === address) continue;
      seen.current[id] = address;
      const list = next[id] ?? [];
      if (list[0] === address) continue;
      next = { ...next, [id]: [address, ...list.filter((url) => url !== address)].slice(0, URL_HISTORY_LIMIT) };
    }
    if (next !== history) save(next);
  }, [tunnels, history]);
  const remove = (id: string, url: string) => {
    const list = (history[id] ?? []).filter((item) => item !== url);
    const { [id]: _old, ...rest } = history;
    save(list.length ? { ...rest, [id]: list } : rest);
  };
  return { history, remove };
}

const PAGE_TITLES: Record<ViewFilter, string> = {
  all: "All tunnels",
  running: "Running",
  favorites: "Favorites",
};

function Empty({
  query,
  hasTunnels,
  view,
  group,
  matchingHost,
  onNavigate,
  onShowAll,
}: {
  query: string;
  hasTunnels: boolean;
  view: ViewFilter;
  group?: { id: string; name: string };
  matchingHost?: string;
  onNavigate: (screen: string, param?: string) => void;
  onShowAll: () => void;
}) {
  if (group)
    return (
      <div className="empty">
        <h1>{group.name} has no tunnels</h1>
        <p className="muted">Choose the tunnels this group should start and stop together, or create one in it.</p>
        <div className="actions">
          <button className="primary" onClick={() => onNavigate("groups", group.id)}>
            Choose tunnels
          </button>
          <button onClick={() => onNavigate("editor")}>
            <PlusGlyph />
            New tunnel
          </button>
        </div>
      </div>
    );
  if (hasTunnels && !query)
    return (
      <div className="empty">
        <h1>{view === "running" ? "Nothing is running" : view === "favorites" ? "No favorites yet" : "No tunnels"}</h1>
        <p className="muted">
          {view === "favorites"
            ? "Mark a tunnel with ☆ to keep it here and in the tray."
            : "Start a tunnel from All tunnels or with ⌘K."}
        </p>
        <div className="actions">
          <button onClick={onShowAll}>Show all tunnels</button>
        </div>
      </div>
    );
  return (
    <div className="empty">
      <h1>{hasTunnels ? `No tunnel matches “${query}”` : "No tunnels yet"}</h1>
      <p className="muted">
        {hasTunnels
          ? "Search covers names, SSH hosts and ports."
          : "Create one from an SSH host, a pasted command or manual settings."}
      </p>
      <div className="actions">
        {matchingHost && (
          <button className="primary" onClick={() => onNavigate("editor", `host:${matchingHost}`)}>
            <PlusGlyph />
            Create from {matchingHost}
          </button>
        )}
        <button
          className={matchingHost ? "" : "primary"}
          onClick={() => onNavigate("editor", query ? `name:${query}` : "")}
        >
          <PlusGlyph />
          {query ? `Create tunnel for “${query}”` : "New tunnel"}
        </button>
        <button onClick={() => onNavigate("editor", "paste")}>
          <PasteGlyph />
          Paste command
        </button>
      </div>
    </div>
  );
}

/** A sidebar group opens its own page; the button acts on the whole group. */
function GroupNav({
  name,
  members,
  current,
  onOpen,
  onStart,
  onStop,
}: {
  name: string;
  members: TunnelView[];
  current: boolean;
  onOpen: () => void;
  onStart: () => void;
  onStop: () => void;
}) {
  const running = members.filter((item) => isActive(item.status.state)).length;
  const failed = members.some((item) => item.status.state === "failed");
  const state = failed ? "failed" : running === 0 ? "stopped" : running === members.length ? "running" : "starting";
  return (
    <div className={`group-nav ${current ? "group-nav-current" : ""}`}>
      <button className="nav" aria-current={current ? "page" : undefined} onClick={onOpen}>
        <span className={`status-dot status-dot-${state}`} />
        <span className="nav-label">{name}</span>
        <span className="nav-count">
          {running}/{members.length}
        </span>
      </button>
      <button
        className="group-action"
        disabled={members.length === 0}
        aria-label={`${running ? "Stop" : "Start"} group ${name}`}
        title={running ? "Stop all" : "Start all"}
        onClick={running ? onStop : onStart}
      >
        {running ? <StopGlyph /> : <PlayGlyph />}
      </button>
    </div>
  );
}

/** As many groups as the row has room for; the rest are behind +N. */
function GroupChips({ labels }: { labels: string[] }) {
  const box = useRef<HTMLSpanElement>(null);
  const sizer = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState(labels.length);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const widths = Array.from(sizer.current?.children ?? []).map((chip) => chip.getBoundingClientRect().width);
      const more = widths.pop() ?? 0;
      setFit(fitCount(widths, more, element.clientWidth, parseFloat(getComputedStyle(element).columnGap) || 0));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Inter loads after first paint and changes every width.
    document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, [labels.join("\0")]);
  if (labels.length === 0) return null;
  const hidden = labels.slice(fit);
  return (
    <span className="group-chips" ref={box}>
      {labels.slice(0, fit).map((label, index) => (
        <span className="group-chip" key={index} title={label}>
          {label}
        </span>
      ))}
      {hidden.length > 0 && (
        <HoverTip className="group-chip group-more" lines={hidden}>
          +{hidden.length}
        </HoverTip>
      )}
      <span className="group-chips-sizer" ref={sizer} aria-hidden="true">
        {labels.map((label, index) => (
          <span className="group-chip" key={index}>
            {label}
          </span>
        ))}
        <span className="group-chip">+{labels.length}</span>
      </span>
    </span>
  );
}

function TunnelRow({
  view,
  selected,
  spotlight,
  profileNames,
  groupNames,
  hideGroup,
  now,
  pending,
  urlHistory,
  onRemoveURL,
  actionError,
  onDismissError,
  onSelect,
  onToggle,
  onFavorite,
  onVault,
  onEdit,
  remote,
  activeContext,
  localForwards,
  onForwardToLocal,
}: {
  view: TunnelView;
  selected: boolean;
  /** Just saved: scroll here, and mark the row when it is new. */
  spotlight?: { flash: boolean };
  profileNames: Map<string, string>;
  groupNames: Map<string, string>;
  /** The group whose page this is: its chip would only repeat the heading. */
  hideGroup: string | null;
  now: number;
  pending?: "start" | "stop";
  urlHistory?: string[];
  onRemoveURL: (url: string) => void;
  actionError?: string;
  onDismissError: () => void;
  onSelect: () => void;
  onToggle: () => void;
  onFavorite: () => void;
  onVault: () => void;
  onEdit: () => void;
  remote: boolean;
  activeContext: string;
  localForwards: Record<string, LocalForward>;
  onForwardToLocal: (tunnelID: string, listen: string) => Promise<void>;
}) {
  const forwards = displayForwards(view, urlHistory);
  const active = isActive(view.status.state);
  const error = view.status.error || actionError || "";
  // Running tunnels show where to reach them; stopped ones stay one line until opened.
  const [manual, setManual] = useState<boolean | null>(null);
  const expanded = forwards.length > 0 && (manual ?? active);
  const command = commandSummary(view.tunnel);
  const uptime = runningTime(view, now);
  const groupLabels = (view.tunnel.groups ?? [])
    .filter((group) => group !== hideGroup)
    .map((group) => groupNames.get(group) ?? group);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!spotlight) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [spotlight]);
  return (
    <article
      ref={card}
      role="listitem"
      className={`tunnel-card ${active ? "tunnel-card-active" : ""} ${selected ? "tunnel-card-selected" : ""} ${spotlight?.flash ? "tunnel-card-new" : ""} ${expanded || error ? "tunnel-card-with-children" : ""} ${error ? "tunnel-card-with-error" : ""}`}
    >
      <div className="tunnel-row" onClick={onSelect}>
        {forwards.length > 0 ? (
          <button
            className="row-expand icon-button"
            onClick={(event) => {
              event.stopPropagation();
              setManual(!expanded);
            }}
            aria-label={`${expanded ? "Hide" : "Show"} ${forwards.length === 1 ? "endpoint" : "endpoints"} of ${view.tunnel.name}`}
            aria-expanded={expanded}
          >
            <ChevronGlyph expanded={expanded} />
          </button>
        ) : (
          <span className="row-expand" aria-hidden="true" />
        )}
        <span className={`status-dot status-dot-${view.status.state}`} />
        <div className="row-main">
          <span className="row-line-top">
            <span className="row-title">
              <button
                className={`favorite-action ${view.tunnel.favorite ? "favorite-on" : ""}`}
                aria-label={`${view.tunnel.favorite ? "Remove from" : "Add to"} favorites`}
                aria-pressed={!!view.tunnel.favorite}
                onClick={(event) => {
                  event.stopPropagation();
                  onFavorite();
                }}
              >
                <StarGlyph filled={!!view.tunnel.favorite} />
              </button>
              <button className="name row-name" title={view.tunnel.name}>
                {view.tunnel.name}
              </button>
            </span>
            <span className="row-tags">
              {view.tunnel.profile && (
                <span className="profile-chip" title="Profile">
                  {profileNames.get(view.tunnel.profile) ?? view.tunnel.profile}
                </span>
              )}
              <GroupChips labels={groupLabels} />
              <AgentBadge owner={view.owner} />
              {view.owner?.ephemeral && <EphemeralTag />}
            </span>
          </span>
          <span className="row-line-bottom">
            <span className="row-command" title={command}>
              {command}
            </span>
            {view.status.stale && <span className="stale-pill">Restart to apply changes</span>}
          </span>
        </div>
        <span className="row-state" aria-live="polite">
          {pending ? (
            <span className="state state-starting">{pending === "start" ? "Starting…" : "Stopping…"}</span>
          ) : (
            <StateBadge state={view.status.state} />
          )}
          {uptime && !pending && <span className="row-uptime">{uptime}</span>}
        </span>
        <button
          className={`row-action ${active ? "row-action-stop" : "row-action-start"}`}
          onClick={onToggle}
          aria-label={`${active ? "Stop" : "Start"} ${view.tunnel.name}`}
          title={active ? "Stop" : "Start"}
          aria-busy={!!pending}
          disabled={!!pending || view.status.state === "keyring_unavailable"}
        >
          {pending ? <span className="spinner" aria-hidden="true" /> : active ? <StopGlyph /> : <PlayGlyph />}
        </button>
      </div>
      {expanded && (
        <div className="forward-list">
          {forwards.map((forward, index) => (
            <div
              className={`forward-row ${forward.past ? "forward-row-past" : ""}`}
              key={`${forward.kind}:${forward.bind}:${index}`}
            >
              <span className="forward-kind" title={forward.hint}>
                {forward.kind}
              </span>
              <ForwardEndpoint
                value={forward.bind}
                label={forwardLabel(forward.kind, forward.bind)}
                href={forward.bindHref}
                className="forward-bind"
                remoteLocal={remote && forward.bindLocal && view.status.state === "running"}
                contextual={remote}
                contextName={activeContext}
                forwarded={localForwards[`${view.tunnel.id}\u0000${forward.bind}`]}
                onForward={() => onForwardToLocal(view.tunnel.id, forward.bind)}
              />
              {forward.target !== undefined && (
                <>
                  <span className="forward-arrow">→</span>
                  <ForwardEndpoint
                    value={forward.target}
                    label={forwardLabel(forward.kind, forward.target)}
                    href={forward.targetHref}
                    className="forward-target"
                    remoteLocal={remote && forward.targetLocal && view.status.state === "running"}
                    contextual={remote}
                    contextName={activeContext}
                    forwarded={localForwards[`${view.tunnel.id}\u0000${forward.target}`]}
                    onForward={() => onForwardToLocal(view.tunnel.id, forward.target!)}
                  />
                </>
              )}
              {forward.target === undefined && <span className="spacer" />}
              {forward.removable && (
                <button
                  className="icon-button danger-ghost"
                  aria-label={`Remove ${forward.bind} from history`}
                  title="Remove from history"
                  onClick={() => onRemoveURL(forward.bind)}
                >
                  <TrashGlyph />
                </button>
              )}
              <button
                className="icon-button"
                aria-label={`Copy ${remote ? `${activeContext}: ` : ""}${forward.copy}`}
                title="Copy"
                onClick={() => navigator.clipboard.writeText(forward.copy)}
              >
                <CopyGlyph />
              </button>
            </div>
          ))}
        </div>
      )}
      {error && (
        <div className="row-error" role="alert">
          <span>{error}</span>
          {view.status.state === "needs_token" ? (
            <button onClick={onVault}>
              <LockGlyph />
              Add token in Vault
            </button>
          ) : view.status.error ? (
            <button onClick={onEdit}>
              <EditGlyph />
              Edit tunnel
            </button>
          ) : (
            <button onClick={onDismissError}>
              <CloseGlyph />
              Dismiss
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function Detail({
  view,
  profileNames,
  groupNames,
  now,
  pending,
  onNavigate,
  onToggle,
  run,
  onSave,
  remote,
}: {
  view: TunnelView;
  profileNames: Map<string, string>;
  groupNames: Map<string, string>;
  now: number;
  pending?: "start" | "stop";
  onNavigate: (screen: string, param?: string) => void;
  onToggle: () => void;
  run: (operation: Promise<unknown>) => void;
  onSave: () => void;
  /** The tunnel runs on another machine: its folders are not on this one. */
  remote: boolean;
}) {
  const [logs, setLogs] = useState<{ seq: number; line: string }[]>([]);
  type LogSize = "normal" | "sidebar" | "window";
  const [logSizes, setLogSizes] = useState<Record<string, LogSize>>({});
  const [logSidebarWidths, setLogSidebarWidths] = useState<Record<string, number>>({});
  const [logMenuOpen, setLogMenuOpen] = useState(false);
  const detailRef = useRef<HTMLElement>(null);
  const logMenuRef = useRef<HTMLDivElement>(null);
  const logSize = logSizes[view.tunnel.id] ?? "normal";
  const setLogSize = (next: LogSize | ((current: LogSize) => LogSize)) => {
    setLogSizes((current) => {
      const previous = current[view.tunnel.id] ?? "normal";
      return { ...current, [view.tunnel.id]: typeof next === "function" ? next(previous) : next };
    });
  };
  const active = isActive(view.status.state);
  useEffect(() => {
    if (logSize === "normal") return;
    const shrinkLog = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (logMenuOpen) return;
      setLogSize((current) => (current === "window" ? "sidebar" : "normal"));
    };
    window.addEventListener("keydown", shrinkLog);
    return () => window.removeEventListener("keydown", shrinkLog);
  }, [logMenuOpen, logSize, view.tunnel.id]);
  useEffect(() => {
    if (!logMenuOpen) return;
    const closeMenu = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && logMenuRef.current?.contains(event.target as Node)) return;
      setLogMenuOpen(false);
    };
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("keydown", closeMenu);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("keydown", closeMenu);
    };
  }, [logMenuOpen]);
  useEffect(() => setLogMenuOpen(false), [view.tunnel.id]);
  useEffect(() => {
    let mounted = true;
    let initialized = false;
    let pending: { lines: { seq: number; line: string }[]; replace?: boolean }[] = [];
    Service.WatchLogs(view.tunnel.id).then((initial) => {
      if (!mounted) return;
      const next = pending.reduce(
        (current, update) => applyLogUpdate(current, update.lines, update.replace),
        initial ?? [],
      );
      initialized = true;
      pending = [];
      setLogs(next);
    });
    const off = onLogsAppended((event) => {
      if (event.data.id === view.tunnel.id) {
        if (!initialized) {
          pending.push(event.data);
          return;
        }
        setLogs((current) => applyLogUpdate(current, event.data.lines, event.data.replace));
      }
    });
    return () => {
      mounted = false;
      off();
      Service.WatchLogs("");
    };
  }, [view.tunnel.id]);
  const origin = tunnelOrigin(view);
  const dir = view.tunnel.type === "command" ? view.tunnel.command?.dir?.trim() : "";
  // What identifies the tunnel first; process details last. Long values (folders, group lists) get a row each.
  const facts: { key: string; value: ReactNode; full?: boolean; action?: ReactNode }[] = [
    {
      key: origin.label,
      value: origin.value,
      full: view.tunnel.type === "command",
      action: dir && (
        <button
          className="icon-button fact-action"
          aria-label={`Open ${dir} in ${FOLDER_APP}`}
          title={remote ? ONLY_LOCAL_TITLE : `Open in ${FOLDER_APP}`}
          disabled={remote}
          onClick={() => run(Service.OpenFolder(dir))}
        >
          <OpenFolderGlyph />
        </button>
      ),
    },
    {
      key: "Groups",
      value: view.tunnel.groups?.length ? (
        <span className="detail-groups">
          {view.tunnel.groups.map((id) => (
            <span className="group-chip" key={id}>
              {groupNames.get(id) ?? id}
            </span>
          ))}
        </span>
      ) : (
        "None"
      ),
      full: true,
    },
    {
      key: "Profile",
      value: view.tunnel.profile ? (profileNames.get(view.tunnel.profile) ?? view.tunnel.profile) : "None",
    },
    { key: "Auto-reconnect", value: view.tunnel.reconnect ? "On" : "Off" },
    {
      key: "Uptime",
      value: runningTime(view, now) || "—",
    },
    { key: "PID", value: view.status.pid ? String(view.status.pid) : "—" },
    {
      key: "Tool",
      value: view.toolPath || (
        <button className="link-button" onClick={() => onNavigate("settings", binariesParam(view.tunnel.type))}>
          Not found
        </button>
      ),
    },
  ];
  const sidebarWidth = logSidebarWidths[view.tunnel.id];
  const logText = logs.map((line) => line.line).join("\n");
  const saveLog = () => {
    const url = URL.createObjectURL(new Blob([logText], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${view.tunnel.name.replace(/[^a-z0-9._-]+/gi, "-") || "tunnel"}.log`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <aside
      ref={detailRef}
      className={`detail detail-log-${logSize}`}
      aria-label="Tunnel details"
      style={logSize === "sidebar" && sidebarWidth ? { width: sidebarWidth, flex: `0 0 ${sidebarWidth}px` } : undefined}
    >
      <div className="detail-head">
        <div>
          <span className="eyebrow">{TYPE_LABELS[view.tunnel.type] ?? view.tunnel.type}</span>
          <h2>{view.tunnel.name}</h2>
          <div className="detail-head-actions">
            <button
              className={active ? "" : "primary"}
              onClick={onToggle}
              disabled={!!pending || view.status.state === "keyring_unavailable"}
              aria-busy={!!pending}
            >
              {pending ? <span className="spinner" aria-hidden="true" /> : active ? <StopGlyph /> : <PlayGlyph />}
              {pending === "start" ? "Starting…" : pending === "stop" ? "Stopping…" : active ? "Stop" : "Start"}
            </button>
            <button onClick={() => onNavigate("editor", `edit:${view.tunnel.id}`)}>
              <EditGlyph />
              Edit
            </button>
          </div>
        </div>
        <span className={`state-pill state-pill-${view.status.state}`}>
          <StateBadge state={view.status.state} />
        </span>
      </div>
      <div className="ownership-tags">
        <AgentBadge owner={view.owner} />
        {view.owner?.ephemeral && <EphemeralTag onSave={onSave} />}
      </div>
      {view.status.error && <p className="error-text">{view.status.error}</p>}
      {view.status.state === "running" && view.status.address && <DetailAddress address={view.status.address} />}
      <section className="detail-section">
        <span className="field-label">Command</span>
        <CodeBlock text={view.preview}>{view.preview}</CodeBlock>
      </section>
      <dl className="detail-facts">
        {facts.map((fact) => (
          <div key={fact.key} className={fact.full ? "detail-fact-full" : undefined}>
            <dt>{fact.key}</dt>
            <dd className={fact.key === "Tool" || fact.key === "PID" ? "mono" : ""}>
              {fact.action ? (
                <span className="fact-line">
                  <span>{fact.value}</span>
                  {fact.action}
                </span>
              ) : (
                fact.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      {(view.missingSecrets ?? []).map((name) => (
        <button key={name} onClick={() => onNavigate("settings", "vault")}>
          <LockGlyph />
          Add {name} in Vault
        </button>
      ))}
      <section className="detail-section detail-log">
        <div className="section-line">
          <span className="field-label">Log</span>
          <div className="log-actions">
            {logSize === "sidebar" && (
              <button
                className="icon-button copy-button"
                aria-label="Expand log to full window"
                title="Expand log to full window"
                onClick={() => setLogSize("window")}
              >
                <ExpandGlyph />
              </button>
            )}
            {logSize === "normal" ? (
              <button
                className="icon-button copy-button"
                aria-label="Expand log to fill sidebar"
                title="Expand log to fill sidebar"
                onClick={() => {
                  const width = detailRef.current?.getBoundingClientRect().width;
                  if (width) setLogSidebarWidths((current) => ({ ...current, [view.tunnel.id]: width }));
                  setLogSize("sidebar");
                }}
              >
                <DiagonalExpandGlyph />
              </button>
            ) : (
              <button
                className="icon-button copy-button"
                aria-label="Reduce log size"
                title="Reduce log size"
                onClick={() => setLogSize(logSize === "window" ? "sidebar" : "normal")}
              >
                <DiagonalCollapseGlyph />
              </button>
            )}
            <div className="log-menu" ref={logMenuRef}>
              <button
                className="icon-button copy-button"
                aria-label="Log options"
                title="Log options"
                aria-haspopup="menu"
                aria-expanded={logMenuOpen}
                onClick={() => setLogMenuOpen((open) => !open)}
              >
                <MoreVerticalGlyph />
              </button>
              {logMenuOpen && (
                <div className="log-menu-popover" role="menu">
                  <button
                    role="menuitem"
                    onClick={() => {
                      setLogs([]);
                      setLogMenuOpen(false);
                    }}
                  >
                    <TrashGlyph />
                    Clear
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      navigator.clipboard.writeText(logText);
                      setLogMenuOpen(false);
                    }}
                  >
                    <CopyGlyph />
                    Copy
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      saveLog();
                      setLogMenuOpen(false);
                    }}
                  >
                    <DownloadGlyph />
                    Save
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        <pre className="log mono">{logText ? <AnsiText>{logText}</AnsiText> : "No output yet."}</pre>
      </section>
      <div className="detail-actions">
        <button onClick={() => onNavigate("editor", `duplicate:${view.tunnel.id}`)}>
          <DuplicateGlyph />
          Duplicate
        </button>
        {view.status.stale && (
          <button onClick={() => run(Service.Restart(view.tunnel.id))}>
            <RestartGlyph />
            Restart
          </button>
        )}
      </div>
    </aside>
  );
}

/** What the OS calls the app that opens folders. */
const FOLDER_APP = navigator.platform.startsWith("Mac")
  ? "Finder"
  : navigator.platform.startsWith("Win")
    ? "Explorer"
    : "file manager";

const TYPE_LABELS: Record<string, string> = {
  ssh: "SSH",
  ngrok: "ngrok",
  cloudflared: "Cloudflared",
  command: "Command",
};

/** The one fact that says what this tunnel connects, labelled for its type. */
function tunnelOrigin(view: TunnelView): { label: string; value: string } {
  const tunnel = view.tunnel;
  if (tunnel.type === "ssh") return { label: "Host", value: tunnel.ssh?.host || tunnel.ssh?.hostname || "Manual host" };
  if (tunnel.type === "ngrok") return { label: "Domain", value: tunnel.ngrok?.domain || "Assigned by ngrok" };
  if (tunnel.type === "cloudflared") return { label: "Tunnel", value: tunnel.cloudflared?.name || "Quick tunnel" };
  return { label: "Directory", value: tunnel.command?.dir || "Default" };
}

/** Where a running tunnel is reached, first in the panel because it is what people come for. */
function DetailAddress({ address }: { address: string }) {
  const href = webURL(address) || localWebURL(address);
  return (
    <section className="detail-address">
      <span className="field-label">Address</span>
      <div className="detail-address-line">
        {href ? (
          <a
            className="mono"
            href={href}
            onClick={(event) => {
              event.preventDefault();
              void openURL(href);
            }}
          >
            {address}
          </a>
        ) : (
          <span className="mono">{address}</span>
        )}
        <button
          className="icon-button copy-button"
          aria-label="Copy address"
          title="Copy address"
          onClick={() => navigator.clipboard.writeText(address)}
        >
          <CopyGlyph />
        </button>
      </div>
    </section>
  );
}

type DisplayForward = {
  kind: string;
  bind: string;
  /** Absent when the endpoint stands alone, such as the URL a command printed. */
  target?: string;
  hint: string;
  copy: string;
  bindHref?: string;
  targetHref?: string;
  bindLocal?: boolean;
  targetLocal?: boolean;
  /** A remembered URL that the person can drop from the history. */
  removable?: boolean;
  /** Not the current address: kept from an earlier run. */
  past?: boolean;
};

function displayForwards(view: TunnelView, urlHistory: string[] = []): DisplayForward[] {
  const tunnel = view.tunnel;
  if (tunnel.type === "ssh")
    return (tunnel.forwards ?? []).map((forward) => ({
      kind: forward.kind === "L" || forward.kind === "R" ? `-${forward.kind}` : "SOCKS",
      bind: forward.bind,
      target: forward.target || "SOCKS5",
      hint:
        forward.kind === "R"
          ? "Remote forward: the SSH host listens, traffic reaches the target from here"
          : forward.kind === "D"
            ? "SOCKS5 proxy through the SSH host"
            : "Local forward: listens here, reaches the target through the tunnel",
      copy: forward.bind,
      bindHref: forward.kind === "L" || forward.kind === "D" ? localWebURL(forward.bind) : undefined,
      targetHref: forward.kind === "R" ? localWebURL(forward.target || "") : undefined,
      bindLocal: forward.kind === "L" || forward.kind === "D",
      targetLocal: forward.kind === "R",
    }));
  if (tunnel.type === "cloudflared" && tunnel.cloudflared) {
    const source = tunnel.cloudflared.url || "Local service";
    const target = tunnel.cloudflared.hostname || view.status.address || "Public URL";
    const kind = protocolLabel(source, "HTTP");
    return [
      {
        kind,
        bind: source,
        target,
        hint: tunnel.cloudflared.name ? `Named tunnel ${tunnel.cloudflared.name}` : "Quick tunnel",
        copy: source,
        bindHref: inferredWebURL(source, "http", true),
        targetHref: inferredWebURL(target, "https"),
        bindLocal: true,
      },
    ];
  }
  if (tunnel.type === "ngrok" && tunnel.ngrok) {
    const target = tunnel.ngrok.domain || view.status.address || "Public URL";
    const source = tunnel.ngrok.addr || "Local service";
    const kind = (tunnel.ngrok.proto || "http").toUpperCase();
    return [
      {
        kind,
        bind: source,
        target,
        hint: tunnel.ngrok.domain ? "Reserved domain" : "Public ngrok endpoint",
        copy: tunnel.ngrok.addr || target,
        bindHref: kind === "HTTP" ? inferredWebURL(source, "http", true) : undefined,
        targetHref: kind === "HTTP" ? inferredWebURL(target, "https") : undefined,
        bindLocal: true,
      },
    ];
  }
  // A command has no configured endpoint: the URLs it printed (found by the daemon) stand in for one,
  // the current one first, then those remembered from earlier runs.
  if (tunnel.type === "command") {
    const live = view.status.state === "running" ? view.status.address || "" : "";
    return [...new Set([live, ...urlHistory].filter(Boolean))].map((address) => {
      const local = localWebURL(address);
      const past = address !== live;
      return {
        kind: "URL",
        bind: address,
        hint: past ? "Printed by an earlier run" : "First URL in the command's log",
        copy: address,
        bindHref: webURL(address) || local,
        bindLocal: !past && !!local,
        // The current URL stays while the tunnel runs; only remembered ones can go.
        removable: past,
        past,
      };
    });
  }
  return [];
}

function protocolLabel(value: string, fallback: string): string {
  return value.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1].toUpperCase() || fallback;
}

function ForwardEndpoint({
  value,
  label,
  href,
  className,
  remoteLocal = false,
  contextual = false,
  contextName = "local",
  forwarded,
  onForward,
}: {
  value: string;
  label: string;
  href?: string;
  className: string;
  remoteLocal?: boolean;
  contextual?: boolean;
  contextName?: string;
  forwarded?: LocalForward;
  onForward?: () => Promise<void>;
}) {
  const resolvedHref = href || webURL(value);
  const classes = `mono forward-endpoint ${className}`;
  if (remoteLocal)
    return (
      <span className={`forward-endpoint-control ${className}`}>
        <span className="mono forward-endpoint" title={`${contextName}: ${value}`}>
          {contextName}: {label}
        </span>
        <button className="small-button" onClick={() => void onForward?.()}>
          {forwarded ? <ExternalGlyph /> : <ForwardGlyph />}
          {forwarded ? "Open" : "Forward to Local"}
        </button>
      </span>
    );
  return resolvedHref ? (
    <a
      className={classes}
      href={resolvedHref}
      title={value}
      onClick={(event) => {
        event.preventDefault();
        void openURL(resolvedHref);
      }}
    >
      {contextual ? `${contextName}: ${label}` : label}
    </a>
  ) : (
    <span className={classes} title={value}>
      {contextual ? `${contextName}: ${label}` : label}
    </span>
  );
}

/** The host:port part of a URL, which is what a local forward listens for; other endpoints pass through. */
export function endpointOf(value: string): string {
  const url = webURL(value);
  if (!url) return value;
  const parsed = new URL(url);
  // hostname keeps the brackets of an IPv6 literal.
  return `${parsed.hostname}:${parsed.port || (parsed.protocol === "https:" ? "443" : "80")}`;
}

function forwardLabel(kind: string, value: string): string {
  return kind === "HTTP" ? value.replace(/^http:\/\//i, "") : value;
}

function webURL(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function inferredWebURL(value: string, scheme: "http" | "https", local = false): string | undefined {
  const explicit = webURL(value);
  if (explicit) return explicit;
  if (local) {
    const localURL = localWebURL(value);
    if (localURL) return localURL;
  }
  if (!value || /\s|\*/.test(value)) return undefined;
  try {
    const url = new URL(`${scheme}://${value}`);
    return url.hostname ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function localWebURL(value: string): string | undefined {
  const endpoint = value.trim();
  if (!endpoint) return undefined;
  const explicit = webURL(endpoint);
  if (explicit) {
    const url = new URL(explicit);
    return isLocalHost(url.hostname) ? explicit : undefined;
  }
  let host = "localhost";
  let port = endpoint;
  const bracketed = endpoint.match(/^\[([^\]]+)]:(\d+)$/);
  if (bracketed) {
    [, host, port] = bracketed;
  } else if (!/^\d+$/.test(endpoint)) {
    const separator = endpoint.lastIndexOf(":");
    if (separator < 0) return undefined;
    host = endpoint.slice(0, separator) || "localhost";
    port = endpoint.slice(separator + 1);
  }
  const portNumber = Number(port);
  if (!isLocalHost(host) || !Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) return undefined;
  const browserHost =
    host === "0.0.0.0" || host === "*" ? "127.0.0.1" : host === "::" ? "[::1]" : host === "::1" ? "[::1]" : host;
  return `http://${browserHost}:${portNumber}`;
}

function isLocalHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "*" ||
    host === "::" ||
    host === "::1" ||
    /^127(?:\.\d{1,3}){3}$/.test(host)
  );
}

/** Only a running tunnel has a meaningful uptime. */
function runningTime(view: TunnelView, now: number): string {
  return view.status.state === "running" && view.status.startedAt ? formatUptime(view.status.startedAt, now) : "";
}

function formatUptime(startedAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
