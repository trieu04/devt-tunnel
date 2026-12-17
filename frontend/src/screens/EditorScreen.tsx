import { useEffect, useRef, useState } from "react";
import { ScreenHeader } from "../app/ScreenHeader";
import { localOnlyProps } from "../app/remote";
import { TunnelType } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/model/models";
import type { Tunnel } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/model/models";
import { Service } from "../api";
import type { ToolDownloadOffer } from "../../bindings/github.com/trieu04/devt-tunnel/internal/api";
import { DownloadControl } from "../DownloadControl";
import { onToolDownloaded } from "../downloads";
import { binariesParam, missingToolFromFinding } from "../lib/binaries";
import { ConfirmDialog } from "../ConfirmDialog";
import {
  CheckGlyph,
  CloseGlyph,
  CodeBlock,
  FolderGlyph,
  FormGlyph,
  PlayGlyph,
  PlusGlyph,
  SaveGlyph,
  TrashGlyph,
} from "../parts";
import { CloudflaredFields } from "./editor/CloudflaredFields";
import { SecretOption, Field, ShowAllErrors, Toggle } from "./editor/controls";
import { NewGroupDialog } from "./editor/NewGroupDialog";
import { NgrokFields } from "./editor/NgrokFields";
import { SSHFields, SSHHost } from "./editor/SSHFields";

type Named = { id: string; name: string };
type Props = {
  source?: string;
  /** Saved: the tunnel's id, and whether it is a new one. */
  onDone: (id?: string, created?: boolean) => void;
  onNavigate?: (screen: string, param?: string) => void;
  profiles: Named[];
  groups: Named[];
  onDirtyChange?: (dirty: boolean) => void;
  /** Every tunnel, so a default name never repeats one. */
  tunnels?: Named[];
  /** The group page the editor was opened from: a new tunnel starts in it. */
  group?: string;
  /** Another context is active: local-only helpers such as the folder picker are off. */
  remote?: boolean;
};

export function EditorScreen({
  source = "",
  onDone,
  onNavigate,
  profiles,
  groups,
  onDirtyChange,
  tunnels = [],
  group = "",
  remote = false,
}: Props) {
  const [recheck, setRecheck] = useState(0);
  const [draft, setDraft] = useState<Tunnel | null>(null);
  const [original, setOriginal] = useState("");
  const [paste, setPaste] = useState(source === "paste" ? "" : "");
  const [pasteMode, setPasteMode] = useState(source === "paste");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [evaluation, setEvaluation] = useState<{
    preview: string;
    buildError: string;
    findings: { severity: string; message: string; field?: string }[];
  }>({ preview: "", buildError: "", findings: [] });
  const [lastPreview, setLastPreview] = useState("");
  const [hosts, setHosts] = useState<SSHHost[]>([]);
  const [sshConfigPath, setSSHConfigPath] = useState("~/.ssh/config");
  const [secrets, setSecrets] = useState<SecretOption[]>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  // Groups made here show at once, before the overview reports them.
  const [createdGroups, setCreatedGroups] = useState<Named[]>([]);
  const groupOptions = [...groups, ...createdGroups.filter((made) => !groups.some((group) => group.id === made.id))];
  const request = useRef(0);
  const importRequest = useRef(0);

  useEffect(() => {
    setPaste("");
    setPasteMode(source === "paste");
    const load = async () => {
      let value: Tunnel;
      if (source.startsWith("edit:")) {
        const id = source.slice(5);
        const overview = await Service.Overview();
        value = structuredClone((overview.tunnels ?? []).find((v) => v.tunnel.id === id)!.tunnel);
      } else if (source.startsWith("duplicate:")) {
        // The suggested id is only a hint: saving creates a tunnel only from an empty id.
        const copy = await Service.DuplicateDraft(source.slice(10));
        value = {
          ...copy,
          id: "",
          name: uniqueName(
            copy.name,
            tunnels.map((tunnel) => tunnel.name),
          ),
        };
      } else {
        value = await Service.NewDraft(TunnelType.TypeSSH);
        if (source.startsWith("host:")) value.ssh = { ...(value.ssh ?? {}), host: source.slice(5) };
        if (source.startsWith("name:")) value.name = source.slice(5);
        if (group) value.groups = [group];
      }
      setDraft(value);
      setOriginal(stable(value));
    };
    load().catch((reason) => setError(String(reason)));
    Service.ListSecrets().then((result) => setSecrets(result ?? []));
  }, [source]);

  const draftProfile = draft?.profile ?? "";
  useEffect(() => {
    Service.SSHHosts(draftProfile).then((result) => {
      setHosts(result.hosts ?? []);
      setSSHConfigPath(result.configPath || "~/.ssh/config");
    });
  }, [draftProfile]);

  useEffect(() => {
    if (!draft) return;
    const id = ++request.current;
    const timer = window.setTimeout(
      () =>
        Service.EvaluateDraft(draft).then((result) => {
          if (id !== request.current) return;
          const next = { preview: result.preview, buildError: result.buildError, findings: result.findings ?? [] };
          setEvaluation(next);
          if (next.preview) setLastPreview(next.preview);
        }),
      150,
    );
    return () => clearTimeout(timer);
  }, [draft, recheck]);
  // A download finished (here or elsewhere): evaluate again so the check turns green.
  useEffect(() => onToolDownloaded(() => setRecheck((count) => count + 1)), []);

  useEffect(() => {
    const id = ++importRequest.current;
    if (!pasteMode || !paste.trim()) return;
    const detectedType = detectCommandType(paste);
    if (detectedType) {
      Service.NewDraft(detectedType)
        .then((fresh) => {
          if (id !== importRequest.current) return;
          setDraft((current) => (current?.type === detectedType ? current : mergeImportedDraft(current, fresh)));
        })
        .catch(() => {});
    }
    const timer = window.setTimeout(() => {
      Service.ImportCommand(paste)
        .then((result) => {
          if (id !== importRequest.current) return;
          if (detectedType && result.tunnel.type !== detectedType) return;
          setDraft((current) => mergeImportedDraft(current, result.tunnel));
          setWarnings(result.warnings ?? []);
          setError("");
        })
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(timer);
  }, [paste, pasteMode]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        save(event.shiftKey);
      }
      if (event.key === "Escape" && !discardOpen) cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const dirty = !!draft && stable(draft) !== original;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const blocking =
    !!evaluation.buildError ||
    evaluation.findings.some(
      (finding) =>
        finding.severity === "error" && !finding.message.includes("missing") && !finding.message.includes("not found"),
    );
  const missing = missingFields(draft);
  const autoName = draft
    ? uniqueName(
        defaultName(draft),
        tunnels.filter((tunnel) => tunnel.id !== draft.id).map((tunnel) => tunnel.name),
      )
    : "";
  const startBlocked = evaluation.findings.some((finding) => finding.severity === "error");
  const save = async (start: boolean) => {
    if (!draft) return;
    if (missing.length) {
      // Point at what is left instead of a silently disabled button.
      setShowErrors(true);
      window.setTimeout(() => {
        const field = document.querySelector<HTMLElement>(
          ".editor-form .field-invalid input, .editor-form .field-invalid select, .editor-form .field-invalid textarea",
        );
        field?.scrollIntoView({ block: "center" });
        field?.focus();
      });
      return;
    }
    if (evaluation.buildError || (start && startBlocked)) return;
    setError("");
    try {
      const id = await Service.SaveTunnel({ ...draft, name: draft.name.trim() || autoName }, start);
      onDone(id, !draft.id);
    } catch (reason) {
      setError(String(reason));
    }
  };
  const cancel = () => {
    if (!dirty) onDone();
    else setDiscardOpen(true);
  };
  const update = (patch: Partial<Tunnel>) => setDraft((current) => (current ? { ...current, ...patch } : current));
  const switchType = async (type: TunnelType) => {
    if (draft?.id) return;
    const fresh = await Service.NewDraft(type);
    setDraft({
      ...fresh,
      name: draft?.name ?? "",
      profile: draft?.profile,
      groups: draft?.groups,
      favorite: draft?.favorite,
      reconnect: draft?.reconnect,
      startOnLaunch: draft?.startOnLaunch,
    });
  };
  const createGroup = async (name: string) => {
    if (!draft) return;
    const existing = groupOptions.find((group) => group.name.toLowerCase() === name.toLowerCase());
    const id = existing?.id ?? (await Service.SaveGroup({ id: "", name, description: "" }, []));
    if (!existing) setCreatedGroups((current) => [...current, { id, name }]);
    setDraft((current) =>
      current && !(current.groups ?? []).includes(id)
        ? { ...current, groups: [...(current.groups ?? []), id] }
        : current,
    );
  };
  const parse = async () => {
    try {
      const result = await Service.ImportCommand(paste);
      // Keep what the person already chose, such as the groups, around the parsed command.
      setDraft((current) => mergeImportedDraft(current, result.tunnel));
      setWarnings(result.warnings ?? []);
      setPaste("");
      setPasteMode(false);
    } catch (reason) {
      setError(String(reason));
    }
  };

  const chooseDir = async () => {
    try {
      const picked = await Service.PickDirectory("Choose working directory", draft?.command?.dir ?? "");
      if (picked)
        setDraft((current) =>
          current?.command ? { ...current, command: { ...current.command, dir: picked } } : current,
        );
    } catch (reason) {
      setError(String(reason));
    }
  };
  const title = draft?.id
    ? `Edit ${draft.name || autoName}`
    : source.startsWith("duplicate:")
      ? "Duplicate tunnel"
      : "New tunnel";

  if (!draft)
    return (
      <main className="screen editor">
        <ScreenHeader title={title} onHome={() => onDone()} />
        <p className="screen-loading">Loading editor…</p>
      </main>
    );
  return (
    <main className="screen editor">
      <ScreenHeader title={title} onHome={cancel}>
        <SaveHint missing={missing} blocking={blocking} startBlocked={startBlocked} shown={showErrors} />
        {dirty && <span className="unsaved-pill">Unsaved changes</span>}
        <button onClick={cancel}>
          <CloseGlyph />
          Cancel
        </button>
        <button className="outline-strong" onClick={() => save(false)} disabled={blocking}>
          <SaveGlyph />
          Save
        </button>
        <button className="primary" onClick={() => save(true)} disabled={blocking || startBlocked}>
          <PlayGlyph />
          Save & start
        </button>
      </ScreenHeader>
      {error && (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      )}
      <ShowAllErrors.Provider value={showErrors}>
        <div className="editor-layout">
          <div className="editor-form">
            <section className="card source-card">
              <div className="source-row">
                <strong>Paste a command</strong>
                <input
                  className="mono"
                  value={paste}
                  onChange={(event) => {
                    setPaste(normalizeCommandDashes(event.target.value));
                    setPasteMode(true);
                  }}
                  placeholder="ssh -N -L 8080:localhost:80 server1"
                />
                <button className="outline-strong" onClick={parse} disabled={!paste.trim()}>
                  <FormGlyph />
                  Fill form
                </button>
              </div>
              <p className="muted">
                Parses ssh, ngrok and cloudflared commands into the fields below. Nothing runs until you start the
                tunnel.
              </p>
              {warnings.map((warning) => (
                <p className="warning" key={warning}>
                  {warning}
                </p>
              ))}
            </section>
            <div
              className={`editor-config ${pasteMode && paste.trim() ? "editor-config-disabled" : ""}`}
              aria-disabled={pasteMode && !!paste.trim()}
            >
              <div className="segments type-segments" role="group" aria-label="Tunnel type">
                {TYPE_OPTIONS.map(([type, label]) => (
                  <button
                    key={type}
                    aria-pressed={draft.type === type}
                    disabled={!!draft.id}
                    onClick={() => switchType(type)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {draft.type === "ssh" && (
                <SSHFields
                  draft={draft}
                  update={update}
                  hosts={hosts}
                  configPath={sshConfigPath}
                  secrets={secrets}
                  onHostsReloaded={(items, path) => {
                    setHosts(items);
                    setSSHConfigPath(path);
                  }}
                />
              )}
              {draft.type === "ngrok" && <NgrokFields draft={draft} update={update} secrets={secrets} />}
              {draft.type === "cloudflared" && <CloudflaredFields draft={draft} update={update} secrets={secrets} />}
              {draft.type === "command" && (
                <section className="card grid command-fields">
                  <h2>Command</h2>
                  <Field label="Command line" invalid={!draft.command?.line.trim()} full>
                    <textarea
                      className="mono"
                      value={draft.command?.line ?? ""}
                      required
                      spellCheck={false}
                      placeholder="pnpm dev --port 3000"
                      aria-invalid={!draft.command?.line.trim()}
                      onChange={(event) => update({ command: { ...draft.command!, line: event.target.value } })}
                    />
                  </Field>
                  <Field
                    label="Working directory"
                    full
                    hint="The folder the command runs in. Accepts ~ for your home folder."
                  >
                    <span className="address">
                      <input
                        className="mono"
                        value={draft.command?.dir ?? ""}
                        spellCheck={false}
                        placeholder="~/projects/app"
                        onChange={(event) => update({ command: { ...draft.command!, dir: event.target.value } })}
                      />
                      <button
                        type="button"
                        className="pick-button"
                        {...localOnlyProps(remote)}
                        onClick={(event) => {
                          // Inside the field's label: keep the click from focusing the input instead.
                          event.preventDefault();
                          void chooseDir();
                        }}
                      >
                        <FolderGlyph />
                        Choose…
                      </button>
                    </span>
                  </Field>
                  <Field
                    label="Ready log regex"
                    full
                    hint="The tunnel counts as running once a log line matches. Empty: after it stays up for 3 seconds."
                  >
                    <input
                      className="mono"
                      value={draft.command?.readyLog ?? ""}
                      spellCheck={false}
                      placeholder="Local:\s+https?://\S+"
                      onChange={(event) => update({ command: { ...draft.command!, readyLog: event.target.value } })}
                    />
                  </Field>
                </section>
              )}
            </div>
            {draft.id && (
              <section className="danger-zone card">
                <div>
                  <strong>Delete tunnel</strong>
                  <p className="muted">This removes the definition but keeps referenced secrets in the Vault.</p>
                </div>
                <button className="danger" onClick={() => setDeleteOpen(true)}>
                  <TrashGlyph />
                  Delete “{draft.name}”
                </button>
              </section>
            )}
          </div>
          <aside className="editor-aside">
            <section className="card basics-card">
              <h2>Basics</h2>
              <Field label="Name">
                <input
                  value={draft.name}
                  placeholder={autoName}
                  onChange={(event) => update({ name: event.target.value })}
                />
                {!draft.name.trim() && (
                  <small>
                    Left empty, it will be named <strong>{autoName}</strong>.
                  </small>
                )}
              </Field>
              <Field label="Profile">
                <select value={draft.profile ?? ""} onChange={(event) => update({ profile: event.target.value })}>
                  <option value="">No profile (default SSH config)</option>
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="field full">
                <span className="field-label">Groups</span>
                <div className="profile-options">
                  {groupOptions.map((group) => {
                    const pressed = (draft.groups ?? []).includes(group.id);
                    return (
                      <button
                        key={group.id}
                        aria-pressed={pressed}
                        onClick={() =>
                          update({
                            groups: pressed
                              ? (draft.groups ?? []).filter((id) => id !== group.id)
                              : [...(draft.groups ?? []), group.id],
                          })
                        }
                      >
                        {pressed ? <CheckGlyph /> : <PlusGlyph />}
                        {group.name}
                      </button>
                    );
                  })}
                  <button className="add-dashed" onClick={() => setNewGroupOpen(true)}>
                    <PlusGlyph />
                    New group
                  </button>
                </div>
              </div>
              <div className="full toggle-row">
                <Toggle
                  label="Start when devt-tunnel opens"
                  value={!!draft.startOnLaunch}
                  onChange={(startOnLaunch) => update({ startOnLaunch })}
                />
                <Toggle
                  label="Reconnect automatically"
                  value={!!draft.reconnect}
                  onChange={(reconnect) => update({ reconnect })}
                />
              </div>
            </section>
            <section className="card">
              <h2>Command preview</h2>
              <CodeBlock text={evaluation.preview || lastPreview} dim={!!evaluation.buildError}>
                {evaluation.preview || lastPreview || "Complete the required fields."}
              </CodeBlock>
              {evaluation.buildError && <p className="error-text">{evaluation.buildError}</p>}
              <p className="muted preview-note">Updates as you edit. This is exactly what devt-tunnel runs.</p>
            </section>
            <section className="card">
              <h2>Checks</h2>
              <ul className="findings">
                {evaluation.findings.map((finding) => (
                  <li
                    className={
                      finding.severity === "error" ? "error-text" : finding.severity === "ok" ? "ok-text" : "warning"
                    }
                    key={`${finding.field}:${finding.message}`}
                  >
                    {finding.message}
                    {missingToolFromFinding(finding) && (
                      <MissingToolFix tool={missingToolFromFinding(finding)!} onNavigate={onNavigate} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
            <section className="storage-note">
              <strong>Where this is stored</strong>
              <span>
                Tunnel definition: <span className="mono">~/.config/devt-tunnel/tunnels.toml</span>
              </span>
              <span>Keys, tokens and passphrases: OS keychain, never in the file</span>
            </section>
          </aside>
        </div>
      </ShowAllErrors.Provider>
      <NewGroupDialog open={newGroupOpen} onCreate={createGroup} onCancel={() => setNewGroupOpen(false)} />
      <ConfirmDialog
        open={deleteOpen}
        title={`Delete ${draft.name}?`}
        description="This removes the tunnel definition and stops it if it is running. Referenced secrets stay in the Vault."
        confirmLabel="Delete tunnel"
        busyLabel="Deleting…"
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          await Service.DeleteTunnel(draft.id);
          onDone();
        }}
      />
      <ConfirmDialog
        open={discardOpen}
        title="Discard unsaved changes?"
        description="Your tunnel edits will be lost."
        confirmLabel="Discard changes"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={async () => {
          setDiscardOpen(false);
          onDone();
        }}
      />
    </main>
  );
}

const TYPE_OPTIONS: [TunnelType, string][] = [
  [TunnelType.TypeSSH, "SSH"],
  [TunnelType.TypeCloudflared, "Cloudflared"],
  [TunnelType.TypeNgrok, "ngrok"],
  [TunnelType.TypeCommand, "Command"],
];

/** The short form of an endpoint for a name: its port, or its host when it has none. */
export function shortEndpoint(value: string | undefined): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `tcp://${text}`);
    if (url.port) return url.port;
    if (/^\d+$/.test(text)) return text;
    return url.hostname.replace(/^\[|\]$/g, "");
  } catch {
    return text.replace(/[^\w.-]+/g, " ").trim();
  }
}

/**
 * The name a tunnel gets when the person leaves Name empty: the tool and what it
 * reaches, in plain words, such as "gsk1 8080", "cloudflared 3000" or "pnpm dev".
 */
export function defaultName(draft: Tunnel): string {
  const join = (...parts: (string | undefined)[]) =>
    parts
      .filter(Boolean)
      .join(" ")
      .replace(/[^\w.@ -]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40)
      .trim();
  if (draft.type === TunnelType.TypeSSH) {
    const host = draft.ssh?.host?.trim() || draft.ssh?.hostname?.trim();
    const port = splitPort(draft.forwards?.[0]?.bind);
    return host ? join(host, port) : "SSH tunnel";
  }
  if (draft.type === TunnelType.TypeNgrok) {
    const target = draft.ngrok?.domain?.trim() || shortEndpoint(draft.ngrok?.addr);
    return join("ngrok", target);
  }
  if (draft.type === TunnelType.TypeCloudflared) {
    const target =
      draft.cloudflared?.name?.trim() || draft.cloudflared?.hostname?.trim() || shortEndpoint(draft.cloudflared?.url);
    return join("cloudflared", target);
  }
  // The program and its first arguments, without directories: "pnpm dev", "uv run server.py".
  const words = (draft.command?.line ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map(
      (word) =>
        word
          .replace(/^['"]|['"]$/g, "")
          .split("/")
          .pop() ?? word,
    );
  return join(...words) || "Command";
}

function splitPort(bind: string | undefined): string {
  const port = (bind ?? "").split(":").pop()?.trim() ?? "";
  return /^\d+$/.test(port) ? port : "";
}

/** base, or base 2, base 3… when another tunnel already has that name (ignoring case). */
export function uniqueName(base: string, taken: string[]): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** Labels of the required fields that are still empty, in form order. */
export function missingFields(draft: Tunnel | null): string[] {
  if (!draft) return ["Tunnel"];
  const missing: string[] = [];
  if (draft.type === TunnelType.TypeSSH) {
    if (!draft.ssh?.host?.trim() && !draft.ssh?.hostname?.trim()) missing.push("SSH host");
    if (
      (draft.forwards ?? []).some(
        (forward) => !forward.bind.trim() || (forward.kind !== "D" && !forward.target?.trim()),
      )
    )
      missing.push("Forward ports");
  }
  if (draft.type === TunnelType.TypeNgrok) {
    if (!draft.ngrok?.proto?.trim()) missing.push("Protocol");
    if (!draft.ngrok?.addr?.trim()) missing.push("Local service URL");
  }
  if (
    draft.type === TunnelType.TypeCloudflared &&
    !draft.cloudflared?.name?.trim() &&
    !draft.cloudflared?.secret?.trim() &&
    !draft.cloudflared?.url?.trim()
  )
    missing.push("Local service");
  if (draft.type === TunnelType.TypeCommand && !draft.command?.line?.trim()) missing.push("Command line");
  return missing;
}

/** Says why saving cannot happen yet, next to the buttons it concerns. */
function SaveHint({
  missing,
  blocking,
  startBlocked,
  shown,
}: {
  missing: string[];
  blocking: boolean;
  startBlocked: boolean;
  shown: boolean;
}) {
  let text = "";
  if (missing.length) text = `${shown ? "Fill in" : "Required"}: ${missing.join(", ")}`;
  else if (blocking) text = "Fix the errors under Checks to save";
  else if (startBlocked) text = "Fix the errors under Checks to start";
  if (!text) return null;
  return (
    <span className={`save-hint ${shown && missing.length ? "save-hint-error" : ""}`} role="status">
      {text}
    </span>
  );
}

function stable(value: unknown): string {
  return JSON.stringify(value);
}

export function normalizeCommandDashes(value: string) {
  return value.replace(/[—–]/g, "--");
}

export function detectCommandType(value: string): TunnelType | undefined {
  const command = normalizeCommandDashes(value)
    .trim()
    .replace(/^(?:\$|>)\s+/, "");
  const executable = command
    .split(/\s+/, 1)[0]
    ?.replace(/^['"]|['"]$/g, "")
    .replace(/\\/g, "/");
  const tool = executable
    ?.split("/")
    .pop()
    ?.replace(/\.exe$/i, "")
    .toLowerCase();
  if (tool === "ssh") return TunnelType.TypeSSH;
  if (tool === "cloudflared") return TunnelType.TypeCloudflared;
  if (tool === "ngrok") return TunnelType.TypeNgrok;
  return undefined;
}

function mergeImportedDraft(current: Tunnel | null, imported: Tunnel): Tunnel {
  return {
    ...imported,
    id: "",
    name: current?.name ?? "Imported tunnel",
    profile: current?.profile,
    groups: current?.groups,
    favorite: current?.favorite,
    reconnect: current?.reconnect,
    startOnLaunch: current?.startOnLaunch,
  };
}

/** Inline setup under a "tool not found" check: Download when an artifact exists, and a link to Settings. */
function MissingToolFix({ tool, onNavigate }: { tool: string; onNavigate?: (screen: string, param?: string) => void }) {
  const [offer, setOffer] = useState<ToolDownloadOffer | null>(null);
  useEffect(() => {
    let current = true;
    Service.Tools()
      .then((items) => current && setOffer(items?.find((item) => item.name === tool)?.download ?? null))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [tool]);
  return (
    <div className="finding-fix">
      <DownloadControl tool={tool} offer={offer} primary />
      {onNavigate && (
        <button className="link-button" onClick={() => onNavigate("settings", binariesParam(tool))}>
          Settings → Binaries
        </button>
      )}
    </div>
  );
}
