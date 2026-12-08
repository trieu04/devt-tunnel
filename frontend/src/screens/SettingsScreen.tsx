import { useEffect, useRef, useState } from "react";
import { ScreenHeader } from "../app/ScreenHeader";
import type { Kind } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/secret/models";
import { Overview, Service } from "../api";
import { localOnlyProps } from "../app/remote";
import { Binaries } from "./BinariesSettings";
import { ContextsSettings } from "./ContextsSettings";
import { McpSettings } from "./McpSettings";
import { ConfirmDialog } from "../ConfirmDialog";
import { GroupsScreen } from "./GroupsScreen";
import { ProfilesScreen } from "./ProfilesScreen";
import { relativeTime } from "./settings/parts";
import { ConfigFilesSettings } from "./settings/ConfigFilesSettings";
import { GeneralSettings } from "./settings/GeneralSettings";
import { ShortcutsSettings } from "./settings/ShortcutsSettings";

type Page = "mcp" | "general" | "contexts" | "vault" | "profiles" | "groups" | "ssh" | "binaries" | "shortcuts";

/** The navigation, grouped by what a person comes to change. */
const SECTIONS: { title: string; pages: [Page, string][] }[] = [
  {
    title: "App",
    pages: [
      ["general", "General"],
      ["shortcuts", "Shortcuts"],
    ],
  },
  {
    title: "Connections",
    pages: [
      ["contexts", "Contexts"],
      ["ssh", "Config files"],
      ["vault", "Vault"],
    ],
  },
  {
    title: "Organize",
    pages: [
      ["profiles", "Profiles"],
      ["groups", "Groups"],
    ],
  },
  {
    title: "Advanced",
    pages: [
      ["binaries", "Binaries"],
      ["mcp", "MCP"],
    ],
  },
];

const PAGES: [Page, string][] = SECTIONS.flatMap((section) => section.pages);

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
  const title = PAGES.find(([id]) => id === page)?.[1] ?? "Settings";
  const organizing = page === "profiles" || page === "groups";
  const organizeItem = page === initial ? item : undefined;
  const go = (next: Page) => page !== next && leave(() => setPage(next));
  const issues: Partial<Record<Page, string>> = {
    ssh: overview.configError ? "The definitions file has an error" : undefined,
    shortcuts: overview.shortcutError ? "The global shortcut is not registered" : undefined,
    vault: overview.keychainAvailable ? undefined : "The keyring is unavailable",
  };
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
        <nav className="settings-nav" aria-label="Settings">
          {SECTIONS.map((section) => (
            <div className="settings-nav-section" key={section.title}>
              <h2>{section.title}</h2>
              {section.pages.map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={page === id}
                  aria-current={page === id ? "page" : undefined}
                  onClick={() => go(id)}
                >
                  <span>{label}</span>
                  {issues[id] && <span className="nav-issue" title={issues[id]} aria-label={issues[id]} />}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <section className={`settings-page ${organizing ? "settings-page-organize" : ""}`}>
          {page === "general" && (
            <GeneralSettings overview={overview} remote={remote} onOpen={(next) => go(next as Page)} />
          )}
          {page === "contexts" && <ContextsSettings initial={organizeItem} leaveGuard={leaveGuard} />}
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
          {page === "ssh" && <ConfigFilesSettings overview={overview} remote={remote} />}
          {page === "binaries" && <Binaries overview={overview} focus={organizeItem} remote={remote} />}
          {page === "shortcuts" && <ShortcutsSettings overview={overview} remote={remote} />}
        </section>
      </div>
    </main>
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

export { relativeTime } from "./settings/parts";
