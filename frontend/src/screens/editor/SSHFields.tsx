import { useEffect, useId, useRef, useState } from "react";
import { ForwardKind } from "../../../bindings/github.com/trieu04/devt-tunnel/internal/core/model/models";
import type { Tunnel } from "../../../bindings/github.com/trieu04/devt-tunnel/internal/core/model/models";
import { Service } from "../../api";
import { ChevronGlyph, CopyGlyph, InfoGlyph, PlusGlyph, RefreshGlyph, TrashGlyph } from "../../parts";
import { Field, SecretOption, SecretSelect } from "./controls";
import { joinEndpoint, joinJumps, parseHostPort, splitEndpoint, splitJumps } from "./endpoints";

export type SSHHost = { alias: string; source: string };
export type ResolvedHost = {
  HostName: string;
  User: string;
  Port: string;
  ProxyJump: string;
  IdentityFiles: string[] | null;
};

export function SSHFields({
  draft,
  update,
  hosts,
  configPath,
  secrets,
  onHostsReloaded,
}: {
  draft: Tunnel;
  update: (patch: Partial<Tunnel>) => void;
  hosts: SSHHost[];
  configPath: string;
  secrets: SecretOption[];
  onHostsReloaded: (hosts: SSHHost[], path: string) => void;
}) {
  const ssh = draft.ssh ?? {};
  const [connection, setConnection] = useState<"config" | "manual">(ssh.host || !ssh.hostname ? "config" : "manual");
  const [resolved, setResolved] = useState<ResolvedHost | null>(null);
  const [resolveError, setResolveError] = useState("");
  const [reloading, setReloading] = useState(false);
  const configHost = useRef(ssh.host ?? "");
  const manualConnection = useRef({
    user: ssh.user ?? "",
    hostname: ssh.hostname ?? "",
    port: ssh.port || 22,
    identity: ssh.identity ?? "",
    passphraseSecret: ssh.passphraseSecret ?? "",
  });
  const change = (patch: Record<string, unknown>) => update({ ssh: { ...ssh, ...patch } });
  const changeManual = (patch: Partial<typeof manualConnection.current>) => {
    manualConnection.current = { ...manualConnection.current, ...patch };
    change(patch);
  };
  const flags = ssh.flags ?? [];
  const options = ssh.options ?? {};
  const identityFiles = customIdentityFiles(resolved?.IdentityFiles);

  useEffect(() => {
    if (connection !== "config" || !ssh.host) {
      setResolved(null);
      setResolveError("");
      return;
    }
    let active = true;
    Service.ResolveSSHHost(ssh.host, "")
      .then((value) => {
        if (active) {
          setResolved(value);
          setResolveError("");
        }
      })
      .catch((reason) => {
        if (active) {
          setResolved(null);
          setResolveError(String(reason));
        }
      });
    return () => {
      active = false;
    };
  }, [connection, ssh.host]);

  const chooseConnection = (next: "config" | "manual") => {
    if (connection === "config") configHost.current = ssh.host ?? "";
    else
      manualConnection.current = {
        user: ssh.user ?? "",
        hostname: ssh.hostname ?? "",
        port: ssh.port || 22,
        identity: ssh.identity ?? "",
        passphraseSecret: ssh.passphraseSecret ?? "",
      };
    setConnection(next);
    if (next === "config")
      change({
        host: configHost.current || hosts[0]?.alias || "",
        user: "",
        hostname: "",
        port: 0,
        identity: "",
        passphraseSecret: "",
      });
    else change({ host: "", ...manualConnection.current });
  };
  const reloadHosts = async () => {
    setReloading(true);
    try {
      await Service.ReloadSSHHosts();
      const result = await Service.SSHHosts(draft.profile ?? "");
      onHostsReloaded(result.hosts ?? [], result.configPath || configPath);
    } finally {
      setReloading(false);
    }
  };
  const addForward = (kind: ForwardKind) => {
    // Hosts have safe defaults; ports are left for the person to choose.
    const forward =
      kind === ForwardKind.ForwardDynamic
        ? { kind, bind: "127.0.0.1:" }
        : kind === ForwardKind.ForwardRemote
          ? { kind, bind: "", target: "localhost:" }
          : { kind, bind: "127.0.0.1:", target: "localhost:" };
    update({ forwards: [...(draft.forwards ?? []), forward] });
  };
  const updateForward = (index: number, patch: Record<string, unknown>) => {
    const next = [...(draft.forwards ?? [])];
    next[index] = { ...next[index], ...patch };
    update({ forwards: next });
  };
  const flagInfo = [
    ["-N", "No remote command"],
    ["-C", "Compress traffic"],
    ["-T", "No TTY"],
    ["-A", "Forward ssh-agent"],
    ["-q", "Quiet"],
    ["-v", "Verbose log"],
  ];

  return (
    <section className="card ssh-card">
      <div className="section-heading">
        <div>
          <h2>Connection</h2>
          <p className="muted">Runs your system ssh, so agent, ProxyJump and Match blocks keep working.</p>
        </div>
      </div>
      <div className="connection-options" role="radiogroup" aria-label="SSH connection source">
        <button
          type="button"
          role="radio"
          aria-checked={connection === "config"}
          onClick={() => chooseConnection("config")}
        >
          <span className="radio-dot" />
          <span>
            <strong>
              Host from <span className="mono">~/.ssh/config</span>
            </strong>
            <small>Use aliases, Match blocks and ProxyJump</small>
          </span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={connection === "manual"}
          onClick={() => chooseConnection("manual")}
        >
          <span className="radio-dot" />
          <span>
            <strong>
              Manual <span className="muted">(user@host)</span>
            </strong>
            <small>Enter connection details directly</small>
          </span>
        </button>
      </div>
      {connection === "config" ? (
        <div className="connection-fields">
          <Field label="SSH host" invalid={!ssh.host?.trim()}>
            <select
              value={ssh.host ?? ""}
              required
              aria-invalid={!ssh.host?.trim()}
              onChange={(event) => {
                configHost.current = event.target.value;
                change({ host: event.target.value, hostname: "" });
              }}
            >
              <option value="">Select a host…</option>
              {hosts.map((host) => (
                <option key={`${host.source}:${host.alias}`} value={host.alias}>
                  {host.alias}
                </option>
              ))}
            </select>
          </Field>
          <div className="ssh-config-meta">
            <span>
              {hosts.length} host{hosts.length === 1 ? "" : "s"} from <span className="mono">{configPath}</span>
              <span>{". "}</span>
              <button type="button" className="inline-text-button" disabled={reloading} onClick={reloadHosts}>
                <RefreshGlyph />
                {reloading ? "Reloading…" : "Reload"}
              </button>
            </span>
          </div>
          {resolved && (
            <div className="resolved-host">
              <span>
                <small>HostName</small>
                <strong>{resolved.HostName || "—"}</strong>
              </span>
              <span>
                <small>User</small>
                <strong>{resolved.User || "—"}</strong>
              </span>
              <span>
                <small>Port</small>
                <strong>{resolved.Port || "22"}</strong>
              </span>
              {identityFiles.length > 0 && (
                <span>
                  <small>IdentityFile</small>
                  <strong className="mono">{identityFiles.join(", ")}</strong>
                </span>
              )}
              {resolved.ProxyJump && resolved.ProxyJump !== "none" && (
                <span className="wide">
                  <small>ProxyJump</small>
                  <strong>{resolved.ProxyJump}</strong>
                </span>
              )}
            </div>
          )}
          {resolveError && <p className="error-text">Could not resolve this host: {resolveError}</p>}
        </div>
      ) : (
        <div className="connection-fields manual-grid">
          <Field label="User">
            <input
              autoComplete="username"
              value={ssh.user ?? ""}
              onChange={(event) => changeManual({ user: event.target.value })}
              placeholder="deploy"
            />
          </Field>
          <Field label="Host" invalid={!ssh.hostname?.trim()}>
            <input
              value={ssh.hostname ?? ""}
              required
              aria-invalid={!ssh.hostname?.trim()}
              onChange={(event) => changeManual({ hostname: event.target.value })}
              placeholder="server.example.com"
            />
          </Field>
          <Field label="Port">
            <input
              type="number"
              min="1"
              max="65535"
              value={ssh.port || 22}
              onChange={(event) => changeManual({ port: Number(event.target.value) || 22 })}
            />
          </Field>
          <Field label="Identity file">
            <input
              value={ssh.identity ?? ""}
              onChange={(event) => changeManual({ identity: event.target.value })}
              placeholder="~/.ssh/id_ed25519"
            />
          </Field>
          <Field label="Key passphrase">
            <SecretSelect
              value={ssh.passphraseSecret ?? ""}
              kind="ssh_passphrase"
              secrets={secrets}
              emptyLabel="None / use agent"
              onChange={(passphraseSecret) => changeManual({ passphraseSecret })}
            />
          </Field>
        </div>
      )}
      <div className="form-divider" />
      <JumpHosts
        value={options.ProxyJump}
        configJump={
          connection === "config" && resolved?.ProxyJump && resolved.ProxyJump !== "none" ? resolved.ProxyJump : ""
        }
        target={connection === "config" ? ssh.host || "" : ssh.hostname || ""}
        hosts={hosts}
        onChange={(value) => {
          const next = { ...options };
          if (value) next.ProxyJump = value;
          else delete next.ProxyJump;
          change({ options: next });
        }}
      />
      <div className="form-divider" />
      <div className="section-line">
        <div>
          <h2>Port forwards</h2>
          <p className="muted">Add local, remote or dynamic SOCKS forwarding.</p>
        </div>
        <div className="forward-actions">
          <button type="button" onClick={() => addForward(ForwardKind.ForwardLocal)}>
            <PlusGlyph />
            -L local
          </button>
          <button type="button" onClick={() => addForward(ForwardKind.ForwardRemote)}>
            <PlusGlyph />
            -R remote
          </button>
          <button type="button" onClick={() => addForward(ForwardKind.ForwardDynamic)}>
            <PlusGlyph />
            -D SOCKS
          </button>
        </div>
      </div>
      <div className="forward-list">
        {(draft.forwards ?? []).map((forward, index) => (
          <ForwardEditor
            key={index}
            forward={forward}
            onChange={(patch) => updateForward(index, patch)}
            onDuplicate={() => {
              const next = [...(draft.forwards ?? [])];
              next.splice(index + 1, 0, { ...forward });
              update({ forwards: next });
            }}
            onDelete={() => update({ forwards: (draft.forwards ?? []).filter((_, n) => n !== index) })}
          />
        ))}
        {!(draft.forwards ?? []).length && <div className="inline-empty">No port forwards yet.</div>}
      </div>
      <div className="form-divider" />
      <div>
        <h2>SSH flags</h2>
        <div className="flag-grid">
          {flagInfo.map(([flag, description]) => (
            <label className="flag-option" key={flag} data-checked={flags.includes(flag)}>
              <input
                type="checkbox"
                checked={flags.includes(flag)}
                onChange={(event) =>
                  change({ flags: event.target.checked ? [...flags, flag] : flags.filter((value) => value !== flag) })
                }
              />
              <span>
                <strong className="mono">{flag}</strong>
                <small>{description}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="options-grid">
        <Field label="ServerAliveInterval">
          <input
            type="number"
            min="0"
            value={options.ServerAliveInterval ?? ""}
            onChange={(event) => change({ options: { ...options, ServerAliveInterval: event.target.value } })}
            placeholder="30"
          />
        </Field>
        <Field label="ExitOnForwardFailure">
          <select
            value={options.ExitOnForwardFailure ?? "yes"}
            onChange={(event) => change({ options: { ...options, ExitOnForwardFailure: event.target.value } })}
          >
            <option value="yes">yes</option>
            <option value="no">no</option>
          </select>
        </Field>
        <Field label="Extra arguments">
          <input
            value={ssh.extraArgs ?? ""}
            onChange={(event) => change({ extraArgs: event.target.value })}
            placeholder="-o TCPKeepAlive=yes"
          />
        </Field>
      </div>
    </section>
  );
}

function ForwardEditor({
  forward,
  onChange,
  onDuplicate,
  onDelete,
}: {
  forward: NonNullable<Tunnel["forwards"]>[number];
  onChange: (patch: Record<string, unknown>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [showInfo, setShowInfo] = useState(false);
  const [bindHost, bindPort] = splitEndpoint(forward.bind);
  const [targetHost, targetPort] = splitEndpoint(forward.target ?? "");
  const bindPortInput = useRef<HTMLInputElement>(null);
  const targetPortInput = useRef<HTMLInputElement>(null);
  const dynamic = forward.kind === "D";
  const remote = forward.kind === "R";
  /** A host field that receives "host:port" splits it, and ":" moves on to the port. */
  const hostChange = (value: string, port: string, side: "bind" | "target") => {
    const parsed = parseHostPort(value);
    if (parsed) {
      onChange({ [side]: joinEndpoint(parsed.host, parsed.port || port) });
      const next = side === "bind" ? bindPortInput.current : targetPortInput.current;
      window.setTimeout(() => {
        next?.focus();
        next?.select();
      });
      return;
    }
    onChange({ [side]: joinEndpoint(value, port) });
  };
  /** A port field that receives "host:port" fills both. */
  const portChange = (value: string, host: string, side: "bind" | "target") => {
    const parsed = parseHostPort(value);
    if (parsed) onChange({ [side]: joinEndpoint(parsed.host || host, parsed.port) });
    else onChange({ [side]: joinEndpoint(host, value.replace(/\D/g, "").slice(0, 5)) });
  };
  return (
    <div className="forward-edit">
      <button
        type="button"
        className="forward-info-toggle"
        aria-label="Toggle forward direction"
        aria-expanded={showInfo}
        onClick={() => setShowInfo((visible) => !visible)}
      >
        <InfoGlyph />
      </button>
      <Field label="Mode">
        <select
          className="forward-kind"
          aria-label="Forward type"
          title={FORWARD_KINDS[forward.kind] ?? ""}
          value={forward.kind}
          onChange={(event) =>
            onChange({
              kind: event.target.value as ForwardKind,
              target: event.target.value === "D" ? "" : forward.target || "localhost:",
            })
          }
        >
          {Object.entries(FORWARD_KINDS).map(([kind, label]) => (
            <option key={kind} value={kind} title={label}>
              -{kind}
            </option>
          ))}
        </select>
      </Field>
      <div className="endpoint-fields">
        <Field label="Bind host">
          <input
            value={bindHost}
            onChange={(event) => hostChange(event.target.value, bindPort, "bind")}
            placeholder={remote ? "localhost" : "127.0.0.1"}
          />
        </Field>
        <Field label="Bind port" invalid={!bindPort.trim()}>
          <input
            ref={bindPortInput}
            className="port-input"
            inputMode="numeric"
            value={bindPort}
            required
            aria-invalid={!bindPort.trim()}
            onChange={(event) => portChange(event.target.value, bindHost, "bind")}
            placeholder={dynamic ? "1080" : "port"}
          />
        </Field>
        {!dynamic && (
          <>
            <span className="forward-arrow">→</span>
            <Field label="Target host">
              <input
                value={targetHost}
                onChange={(event) => hostChange(event.target.value, targetPort, "target")}
                placeholder="localhost"
              />
            </Field>
            <Field label="Target port" invalid={!targetPort.trim()}>
              <input
                ref={targetPortInput}
                className="port-input"
                inputMode="numeric"
                value={targetPort}
                required
                aria-invalid={!targetPort.trim()}
                onChange={(event) => portChange(event.target.value, targetHost, "target")}
                placeholder="port"
              />
            </Field>
          </>
        )}
        {showInfo && (
          <div className="forward-direction">
            <div className="forward-direction-side forward-direction-bind">
              <div className="forward-direction-line" />
              <span>{remote ? "Remote" : "This computer"}</span>
            </div>
            {!dynamic && (
              <div className="forward-direction-side forward-direction-target">
                <div className="forward-direction-line" />
                <span>{remote ? "This computer" : "Remote"}</span>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="forward-edit-actions">
        <button
          type="button"
          className="icon-button"
          aria-label="Duplicate forward below"
          title="Duplicate below"
          onClick={onDuplicate}
        >
          <CopyGlyph />
        </button>
        <button
          type="button"
          className="icon-button danger-ghost"
          aria-label="Delete forward"
          title="Delete"
          onClick={onDelete}
        >
          <TrashGlyph />
        </button>
      </div>
    </div>
  );
}

const FORWARD_KINDS: Record<string, string> = {
  L: "Local: listens here, reaches the target through the SSH host",
  R: "Remote: the SSH host listens, traffic reaches the target from here",
  D: "Dynamic: a SOCKS5 proxy through the SSH host",
};

/**
 * The hosts ssh passes through before the SSH host (ProxyJump), in order.
 * Empty means ssh decides, which includes any ProxyJump in the SSH config.
 */
function JumpHosts({
  value,
  configJump,
  target,
  hosts,
  onChange,
}: {
  value: string | undefined;
  configJump: string;
  target: string;
  hosts: SSHHost[];
  onChange: (value: string) => void;
}) {
  const direct = value?.trim().toLowerCase() === "none";
  const [hops, setHops] = useState<string[]>(() => splitJumps(value));
  // A pasted command can set ProxyJump too: follow it unless it is what is shown already.
  useEffect(() => {
    if (joinJumps(hops) !== joinJumps(splitJumps(value))) setHops(splitJumps(value));
  }, [value]);
  const set = (next: string[]) => {
    setHops(next);
    onChange(joinJumps(next));
  };
  const listID = useId();
  const bodyID = useId();
  const [open, setOpen] = useState(false);
  const summary = hops.filter((hop) => hop.trim()).length
    ? `Through ${hops.filter((hop) => hop.trim()).join(" → ")}`
    : direct
      ? "Direct, ignoring the SSH config"
      : configJump
        ? `Through ${configJump}, from SSH config`
        : "Direct";
  return (
    <div className="jump-hosts">
      <button
        type="button"
        className="collapse-head"
        aria-expanded={open}
        aria-controls={bodyID}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong className="collapse-title">Jump hosts</strong>
          <small className="muted">{summary}</small>
        </span>
        <ChevronGlyph expanded={open} />
      </button>
      {open && (
        <div className="jump-body" id={bodyID}>
          <p className="muted">
            Reach the SSH host through bastions, in order. Each hop is an alias or user@host:port.
          </p>
          <ol className="jump-path" aria-label="Connection path">
            <li className="jump-end">This computer</li>
            {hops.map((hop, index) => (
              <li className="jump-hop" key={index}>
                <span className="jump-arrow" aria-hidden="true">
                  →
                </span>
                <input
                  className="mono"
                  list={listID}
                  value={hop}
                  aria-label={`Jump host ${index + 1}`}
                  placeholder="bastion or user@host:2222"
                  autoFocus={!hop}
                  onChange={(event) => set(hops.map((item, n) => (n === index ? event.target.value : item)))}
                />
                <button
                  type="button"
                  className="icon-button danger-ghost"
                  aria-label={`Remove jump host ${index + 1}`}
                  onClick={() => set(hops.filter((_, n) => n !== index))}
                >
                  <TrashGlyph />
                </button>
              </li>
            ))}
            {!hops.length && configJump && !direct && (
              <li className="jump-hop jump-hop-config">
                <span className="jump-arrow" aria-hidden="true">
                  →
                </span>
                <span className="mono">{configJump}</span>
                <small className="muted">from SSH config</small>
              </li>
            )}
            <li className="jump-end">
              <span className="jump-arrow" aria-hidden="true">
                →
              </span>
              {target || "SSH host"}
            </li>
          </ol>
          <datalist id={listID}>
            {hosts.map((host) => (
              <option key={`${host.source}:${host.alias}`} value={host.alias} />
            ))}
          </datalist>
          <div className="jump-actions">
            <button type="button" className="add-dashed" disabled={direct} onClick={() => set([...hops, ""])}>
              <PlusGlyph />
              Add jump host
            </button>
            {configJump && !hops.length && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={direct}
                  onChange={(event) => onChange(event.target.checked ? "none" : "")}
                />
                Connect directly, ignoring the config's ProxyJump
              </label>
            )}
            {configJump && hops.length > 0 && (
              <small className="muted">Replaces ProxyJump {configJump} from SSH config.</small>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function customIdentityFiles(files: string[] | null | undefined): string[] {
  const defaultNames = new Set([
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ecdsa_sk",
    "id_ed25519",
    "id_ed25519_sk",
    "id_xmss",
    "id_mldsa44_ed25519",
  ]);
  return (files ?? []).filter((file) => {
    const match = file.match(/^~\/.ssh\/([^/]+)$/);
    return !match || !defaultNames.has(match[1]);
  });
}
