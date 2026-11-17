import { useEffect, useMemo, useState } from "react";
import type { Context } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/contexts/models";
import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { Service } from "../api";
import { ConfirmDialog } from "../ConfirmDialog";

const emptyContext = (): Context => ({ name: "", description: "", ssh: "", command: "" });

export function validateContextDraft(context: Context): string {
  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(context.name) || context.name === "local")
    return "Use 1–63 lowercase letters, numbers, dots, underscores or hyphens; local is reserved.";
  if (!context.ssh || context.ssh.startsWith("-")) return "Enter a valid SSH destination.";
  if (context.ssh.startsWith("ssh://")) {
    try {
      const url = new URL(context.ssh);
      if (
        url.protocol !== "ssh:" ||
        !url.hostname ||
        !!url.password ||
        url.pathname !== "" ||
        !!url.search ||
        !!url.hash ||
        (url.port !== "" && (Number(url.port) < 1 || Number(url.port) > 65535))
      )
        return "Enter an ssh:// destination without a path, password, query or fragment.";
    } catch {
      return "Enter a valid ssh:// destination.";
    }
  } else if (!/^[A-Za-z0-9._@:\-[\]]+$/.test(context.ssh)) {
    return "The SSH destination contains unsupported characters.";
  }
  if (
    context.command &&
    (context.command.startsWith("-") ||
      !/^[A-Za-z0-9._/-]+$/.test(context.command) ||
      (context.command.includes("/") && !context.command.startsWith("/")))
  )
    return "The command must be a bare name or absolute path without spaces.";
  return "";
}

export function ContextsSettings({ initial }: { initial?: string }) {
  const [view, setView] = useState<ContextsView | null>(null);
  const [draft, setDraft] = useState<Context>(emptyContext);
  const [previousName, setPreviousName] = useState("");
  const [hosts, setHosts] = useState<{ alias: string }[]>([]);
  const [tests, setTests] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState("");
  const load = async () => setView(await Service.Contexts());
  useEffect(() => {
    void load();
    Service.LocalSSHHosts()
      .then((result) => setHosts(result.hosts ?? []))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!view || !initial || previousName) return;
    const item = (view.contexts ?? []).find((context) => context.name === initial);
    if (item && item.name !== "local") {
      setDraft({ name: item.name, description: item.description, ssh: item.ssh, command: item.command });
      setPreviousName(item.name);
    }
  }, [view, initial, previousName]);
  const saved = (view?.contexts ?? []).filter((context) => context.name !== "local");
  const validation = useMemo(() => validateContextDraft(draft), [draft]);
  const edit = (context: Context) => {
    setDraft({ ...context });
    setPreviousName(context.name);
    setError("");
  };
  const add = () => {
    setDraft(emptyContext());
    setPreviousName("");
    setError("");
  };
  const test = async () => {
    if (validation) return;
    setTesting(true);
    setError("");
    try {
      const result = await Service.TestContext(draft);
      const text = `Daemon ${result.daemonVersion || "unknown"} · API ${result.apiVersion}`;
      setTests((current) => ({ ...current, [draft.name]: text }));
    } catch (reason) {
      const text = String(reason).replace(/^(Error:\s*)+/, "");
      setTests((current) => ({ ...current, [draft.name]: text }));
      setError(text);
    } finally {
      setTesting(false);
    }
  };
  const save = async () => {
    if (validation) return;
    setSaving(true);
    setError("");
    try {
      await Service.SaveContext(draft, previousName);
      setPreviousName(draft.name);
      await load();
    } catch (reason) {
      setError(String(reason).replace(/^(Error:\s*)+/, ""));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="contexts-settings">
      <div className="section-line">
        <div>
          <h1>Contexts</h1>
          <p className="muted">Manage remote devt-tunnel daemons reached through your local OpenSSH client.</p>
        </div>
        <button className="primary" onClick={add}>
          + Add context
        </button>
      </div>
      <div className="context-settings-layout">
        <div className="card context-list">
          <div className="context-list-row context-list-local">
            <strong>Local</strong>
            <span>This machine</span>
          </div>
          {saved.map((context) => (
            <button
              className="context-list-row"
              aria-current={previousName === context.name || undefined}
              key={context.name}
              onClick={() => edit(context)}
            >
              <strong>{context.name}</strong>
              <span>{context.description || context.ssh}</span>
              <small className="mono">{context.ssh}</small>
              {tests[context.name] && <small>{tests[context.name]}</small>}
            </button>
          ))}
          {saved.length === 0 && <p className="muted context-list-empty">No remote contexts yet.</p>}
        </div>
        <div className="card context-form">
          <h2>{previousName ? `Edit ${previousName}` : "Add context"}</h2>
          <label className="field">
            <span>Name</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="prod"
              autoCapitalize="none"
            />
          </label>
          <label className="field">
            <span>SSH destination</span>
            <input
              className="mono"
              list="context-ssh-hosts"
              value={draft.ssh}
              onChange={(event) => setDraft({ ...draft, ssh: event.target.value })}
              placeholder="prod-box or user@host"
              autoCapitalize="none"
            />
            <datalist id="context-ssh-hosts">
              {hosts.map((host) => (
                <option value={host.alias} key={host.alias} />
              ))}
            </datalist>
            <small>Choose a local ~/.ssh/config alias or type a destination.</small>
          </label>
          <label className="field">
            <span>Remote command</span>
            <input
              className="mono"
              value={draft.command}
              onChange={(event) => setDraft({ ...draft, command: event.target.value })}
              placeholder="devt-tunnel"
              autoCapitalize="none"
            />
          </label>
          <label className="field">
            <span>Description</span>
            <input
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder="Production jump box"
            />
          </label>
          {validation && draft.name && <p className="error-text">{validation}</p>}
          {error && <p className="error-text">{error}</p>}
          {draft.name && tests[draft.name] && <p className="muted">Last test: {tests[draft.name]}</p>}
          <div className="actions">
            <div>
              {previousName && (
                <button className="danger" onClick={() => setDeleting(previousName)}>
                  Delete
                </button>
              )}
            </div>
            <div className="actions">
              <button disabled={!!validation || testing || saving} onClick={() => void test()}>
                {testing ? "Testing…" : "Test connection"}
              </button>
              <button className="primary" disabled={!!validation || testing || saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting}?`}
        description="The context is removed from this app. Tunnels on that server keep running."
        confirmLabel="Delete context"
        onCancel={() => setDeleting("")}
        onConfirm={async () => {
          await Service.DeleteContext(deleting);
          add();
          await load();
        }}
      />
    </div>
  );
}
