import { useEffect, useRef, useState } from "react";
import { ScreenHeader } from "../app/ScreenHeader";
import type { Kind } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/secret/models";
import { onSettingsChanged, Overview, Service } from "../api";
import { localOnlyProps } from "../app/remote";
import { SHORTCUTS } from "../app/shortcuts";
import { Binaries } from "./BinariesSettings";
import { ContextsSettings } from "./ContextsSettings";
import { McpSettings } from "./McpSettings";
import { ConfirmDialog } from "../ConfirmDialog";
import { GroupsScreen } from "./GroupsScreen";
import { ProfilesScreen } from "./ProfilesScreen";

type Page = "mcp" | "general" | "contexts" | "vault" | "profiles" | "groups" | "ssh" | "binaries" | "shortcuts";

const PAGES: [Page, string][] = [
  ["general", "General"],
  ["contexts", "Contexts"],
  ["mcp", "MCP"],
  ["vault", "Vault"],
  ["profiles", "Profiles"],
  ["groups", "Groups"],
  ["ssh", "Config files"],
  ["binaries", "Binaries"],
  ["shortcuts", "Shortcuts"],
];

export function SettingsScreen({
  overview,
  initial = "general",
  item,
  onBack,
  refresh,
  remote,
}: {
  overview: Overview;
  initial?: string;
  /** The profile or group to open first, or "new". */
  item?: string;
  onBack: () => void;
  refresh: () => void;
  remote: boolean;
}) {
  const [page, setPage] = useState<Page>(PAGES.some(([id]) => id === initial) ? (initial as Page) : "general");
  const leaveGuard = useRef<((next: () => void) => void) | null>(null);
  const leave = (next: () => void) => (leaveGuard.current ? leaveGuard.current(next) : next());
  const title = page === "ssh" ? "SSH & config files" : capitalize(page);
  const organizing = page === "profiles" || page === "groups";
  const organizeItem = page === initial ? item : undefined;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      // Escape in a field clears or cancels that field, not the whole page.
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )
        return;
      leave(onBack);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <main className="screen settings">
      <ScreenHeader title={title} onHome={() => leave(onBack)}>
        {page === "vault" && (
          <span className={`keychain-pill ${overview.keychainAvailable ? "" : "keychain-pill-error"}`}>
            ▣ {overview.keychainAvailable ? `Stored in ${overview.keychainName}` : "Keyring unavailable"}
          </span>
        )}
      </ScreenHeader>
      <div className="settings-shell">
        <nav className="settings-nav">
          {PAGES.map(([id, label]) => (
            <button key={id} aria-pressed={page === id} onClick={() => page !== id && leave(() => setPage(id))}>
              {label}
            </button>
          ))}
        </nav>
        <section className={`settings-page ${organizing ? "settings-page-organize" : ""}`}>
          {page === "general" && <General overview={overview} remote={remote} />}
          {page === "contexts" && <ContextsSettings initial={organizeItem} />}
          {page === "mcp" &&
            (remote ? (
              <div className="card">
                <h1>MCP</h1>
                <p>MCP is configured per machine; switch to Local.</p>
              </div>
            ) : (
              <McpSettings />
            ))}
          {page === "vault" && <Vault overview={overview} remote={remote} />}
          {page === "profiles" && (
            <ProfilesScreen overview={overview} initial={organizeItem} refresh={refresh} leaveGuard={leaveGuard} />
          )}
          {page === "groups" && (
            <GroupsScreen overview={overview} initial={organizeItem} refresh={refresh} leaveGuard={leaveGuard} />
          )}
          {page === "ssh" && <SSHConfig overview={overview} remote={remote} />}
          {page === "binaries" && <Binaries overview={overview} focus={organizeItem} remote={remote} />}
          {page === "shortcuts" && <Shortcuts overview={overview} />}
        </section>
      </div>
    </main>
  );
}

function General({ overview, remote }: { overview: Overview; remote: boolean }) {
  const [version, setVersion] = useState("");
  const [update, setUpdate] = useState<{ available: boolean; latest: string; url: string } | null>(null);
  const [checksEnabled, setChecksEnabled] = useState(false);
  const [error, setError] = useState("");
  const [cli, setCli] = useState<{ supported: boolean; installed: boolean; link: string; onPath: boolean } | null>(
    null,
  );
  useEffect(() => {
    const load = () => {
      Service.UpdateChecksEnabled().then(setChecksEnabled);
    };
    const off = onSettingsChanged(load);
    Service.CLIStatus().then(setCli);
    Service.AppVersion().then(setVersion);
    load();
    return off;
  }, []);
  const toggleChecks = (enabled: boolean) => {
    setChecksEnabled(enabled);
    Service.SetUpdateChecks(enabled).catch((reason) => setError(String(reason)));
  };
  return (
    <div className="card">
      <h1>General</h1>
      <dl>
        <dt>Version</dt>
        <dd>{version}</dd>
        <dt>Window behavior</dt>
        <dd>Closing keeps tunnels running when a tray is available.</dd>
        <dt>Secrets</dt>
        <dd>{overview.keychainName}</dd>
        {!remote && cli?.supported && (
          <>
            <dt>Command line</dt>
            <dd>
              {cli.installed ? (
                <>
                  <code>devt-tunnel</code> is linked at <code>{cli.link}</code>
                  {!cli.onPath && <> (add its folder to your PATH)</>}
                </>
              ) : (
                <button
                  onClick={() =>
                    Service.InstallCLI()
                      .then(setCli)
                      .catch((reason) => setError(String(reason)))
                  }
                >
                  Install devt-tunnel command
                </button>
              )}
            </dd>
          </>
        )}
        <dt>Updates</dt>
        <dd>
          {update?.available ? <a href={update.url}>Version {update.latest} is available</a> : "Up to date"}{" "}
          <button
            onClick={() =>
              Service.CheckForUpdate(true)
                .then(setUpdate)
                .catch((reason) => setError(String(reason)))
            }
          >
            Check now
          </button>
        </dd>
      </dl>
      <label className="check">
        <input type="checkbox" checked={checksEnabled} onChange={(event) => toggleChecks(event.target.checked)} />
        Check for releases automatically
      </label>
      {error && <p className="error-text">{error}</p>}
      <p className="muted">
        devt-tunnel only connects to the network for the optional release check and for binaries you choose to download.
      </p>
    </div>
  );
}

function Vault({ overview, remote }: { overview: Overview; remote: boolean }) {
  const [secrets, setSecrets] = useState<
    { name: string; kind: Kind; state: string; usedBy: string[] | null; lastUsed: string }[]
  >([]);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [kind, setKind] = useState<Kind>("env" as Kind);
  const [error, setError] = useState("");
  const [auth, setAuth] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<{ name: string; usedBy: string[] | null } | null>(null);
  const load = () => Service.ListSecrets().then((items) => setSecrets(items ?? []));
  useEffect(() => {
    void load();
    Service.UserAuthAvailable().then(setAuth);
    const hide = () => setRevealed({});
    window.addEventListener("blur", hide);
    return () => window.removeEventListener("blur", hide);
  }, []);
  useEffect(() => {
    if (!Object.keys(revealed).length) return;
    const timer = setTimeout(() => setRevealed({}), 30000);
    return () => clearTimeout(timer);
  }, [revealed]);
  const save = async () => {
    try {
      await Service.SetSecret(name, value, kind);
      setName("");
      setValue("");
      setAdding(false);
      await load();
    } catch (reason) {
      setError(String(reason));
    }
  };
  const hide = (secretName: string) =>
    setRevealed((current) => {
      const next = { ...current };
      delete next[secretName];
      return next;
    });
  const edit = (item: { name: string; kind: Kind }) => {
    setName(item.name);
    setKind(item.kind);
    setValue("");
    setAdding(true);
  };
  return (
    <div className="card vault-card">
      <div className="vault-heading">
        <div>
          <h2>Secrets</h2>
          <p>API keys, tunnel tokens and SSH key passphrases. Injected at start, never written to disk.</p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setName("");
            setValue("");
            setKind("env" as Kind);
            setAdding(!adding);
          }}
        >
          + Add secret
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {adding && (
        <div className="secret-add">
          <input placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            <option value="ssh_passphrase">SSH passphrase</option>
            <option value="ngrok">ngrok</option>
            <option value="cloudflared">Cloudflared</option>
            <option value="env">Environment</option>
          </select>
          <input
            type="password"
            autoComplete="new-password"
            placeholder="Value"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <button className="primary" disabled={!name || !value} onClick={save}>
            {secrets.some((secret) => secret.name === name) ? "Replace" : "Add secret"}
          </button>
        </div>
      )}
      <div className="table-scroll">
        <table className="vault-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Value</th>
              <th>Used by</th>
              <th>Last used</th>
              <th>
                <span className="sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {secrets.map((item) => (
              <tr className={item.state === "present" ? "" : "secret-missing"} key={item.name}>
                <td className="mono secret-name">{item.name}</td>
                <td>{kindLabel(item.kind)}</td>
                <td className={`mono ${item.state === "present" ? "" : "error-text"}`}>
                  {revealed[item.name] ?? (item.state === "present" ? "••••••••" : capitalize(item.state))}
                </td>
                <td>{item.usedBy?.join(", ") || <span className="muted">Not used</span>}</td>
                <td className="muted" title={item.lastUsed ? new Date(item.lastUsed).toLocaleString() : undefined}>
                  {item.lastUsed ? relativeTime(item.lastUsed, Date.now()) : "Never"}
                </td>
                <td className="vault-actions">
                  {item.state !== "present" ? (
                    <button className="danger" onClick={() => edit(item)}>
                      Paste token
                    </button>
                  ) : (
                    <>
                      {auth && (
                        <button
                          {...localOnlyProps(remote)}
                          onClick={() =>
                            revealed[item.name]
                              ? hide(item.name)
                              : Service.RevealSecret(item.name)
                                  .then((secret) => setRevealed({ ...revealed, [item.name]: secret }))
                                  .catch((reason) => setError(String(reason)))
                          }
                        >
                          {revealed[item.name] ? "Hide" : "Reveal"}
                        </button>
                      )}
                      <button onClick={() => edit(item)}>Replace</button>
                    </>
                  )}
                  <button className="row-delete" aria-label={`Delete ${item.name}`} onClick={() => setDeleting(item)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!auth && (
        <p className="muted vault-note">
          Reveal is unavailable because this platform has no supported OS authentication prompt. Secrets can still be
          replaced.
        </p>
      )}
      {auth && (
        <p className="muted vault-note">
          Reveal asks for OS authentication. Deleting a secret that a tunnel uses moves that tunnel to “Needs token”.
        </p>
      )}
      {!overview.keychainAvailable && (
        <p className="banner">A Secret Service is required. Plaintext storage is not offered.</p>
      )}
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? "secret"}?`}
        description={
          deleting?.usedBy?.length
            ? `Used by ${deleting.usedBy.join(", ")}. Those tunnels will move to “Needs token”.`
            : "This secret is not used by any tunnel."
        }
        confirmLabel="Delete secret"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await Service.DeleteSecret(deleting.name);
          await load();
        }}
      />
    </div>
  );
}

function SSHConfig({ overview, remote }: { overview: Overview; remote: boolean }) {
  const [hosts, setHosts] = useState<{ configPath: string; hosts: unknown[] | null; warnings: string[] | null } | null>(
    null,
  );
  const load = () => Service.SSHHosts("").then(setHosts);
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="card">
      <h1>SSH & config files</h1>
      <dl>
        <dt>Definitions</dt>
        <dd className="mono">{overview.configPath}</dd>
        <dt>SSH config</dt>
        <dd className="mono">{hosts?.configPath}</dd>
        <dt>Hosts</dt>
        <dd>{hosts?.hosts?.length ?? 0}</dd>
      </dl>
      <div className="actions">
        <button {...localOnlyProps(remote)} onClick={() => Service.RevealConfig()}>
          Reveal definitions
        </button>
        <button onClick={() => Service.Reload()}>Reload definitions</button>
        <button
          onClick={() => {
            Service.ReloadSSHHosts();
            load();
          }}
        >
          Reload hosts
        </button>
      </div>
      {hosts?.warnings?.map((warning) => (
        <p className="warning" key={warning}>
          {warning}
        </p>
      ))}
    </div>
  );
}

function Shortcuts({ overview }: { overview: Overview }) {
  const [value, setValue] = useState(overview.shortcut);
  const [error, setError] = useState(overview.shortcutError);
  return (
    <div className="card">
      <h1>Shortcuts</h1>
      <label className="field">
        <span>Global quick launch</span>
        <div className="address">
          <input value={value} onChange={(event) => setValue(event.target.value)} />
          <button onClick={() => Service.SetShortcut(value).catch((reason) => setError(String(reason)))}>Save</button>
          <button
            onClick={() => {
              setValue("");
              Service.SetShortcut("");
            }}
          >
            Reset
          </button>
        </div>
      </label>
      {error && <p className="error-text">{error}</p>}
      <table>
        <tbody>
          {SHORTCUTS.map((shortcut) => (
            <tr key={shortcut.action}>
              <td>{shortcut.label}</td>
              <td>
                <kbd>{navigator.platform.startsWith("Mac") ? shortcut.mac : shortcut.other}</kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
function kindLabel(value: Kind) {
  return value === "ssh_passphrase"
    ? "SSH key passphrase"
    : value === "cloudflared"
      ? "Cloudflare tunnel token"
      : value === "ngrok"
        ? "ngrok authtoken"
        : "Env variable";
}

/** "5 minutes ago", "3 days ago": the age of a moment, not its exact time. */
export function relativeTime(value: string, now: number): string {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return value;
  const seconds = Math.round((time - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
