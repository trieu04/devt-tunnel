import { useEffect, useMemo, useState } from "react";
import type { Context } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/contexts/models";
import { Service } from "../api";
import { shortcutAction } from "../app/shortcuts";
import { ConfirmDialog } from "../ConfirmDialog";
import { useContexts } from "../useContexts";
import type { LeaveGuard } from "./OrganizeScreen";
import { errorText, PageIntro, relativeTime, StatusPill } from "./settings/parts";
import { PlusGlyph, PulseGlyph, SwitchGlyph, TrashGlyph } from "../parts";

const emptyContext = (): Context => ({ name: "", description: "", ssh: "", command: "" });

export type ContextFieldErrors = Partial<Record<"name" | "ssh" | "command", string>>;

/** The problem with each field of a context draft, so each can be shown beside its field. */
export function contextFieldErrors(context: Context): ContextFieldErrors {
  const errors: ContextFieldErrors = {};
  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(context.name) || context.name === "local")
    errors.name = "Use 1–63 lowercase letters, numbers, dots, underscores or hyphens; local is reserved.";
  if (!context.ssh || context.ssh.startsWith("-")) errors.ssh = "Enter a valid SSH destination.";
  else if (context.ssh.startsWith("ssh://")) {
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
        errors.ssh = "Enter an ssh:// destination without a path, password, query or fragment.";
    } catch {
      errors.ssh = "Enter a valid ssh:// destination.";
    }
  } else if (!/^[A-Za-z0-9._@:\-[\]]+$/.test(context.ssh)) {
    errors.ssh = "The SSH destination contains unsupported characters.";
  }
  if (
    context.command &&
    (context.command.startsWith("-") ||
      !/^[A-Za-z0-9._/-]+$/.test(context.command) ||
      (context.command.includes("/") && !context.command.startsWith("/")))
  )
    errors.command = "The command must be a bare name or absolute path without spaces.";
  return errors;
}

export function validateContextDraft(context: Context): string {
  const errors = contextFieldErrors(context);
  return errors.name ?? errors.ssh ?? errors.command ?? "";
}

type TestResult = { ok: boolean; text: string; at: string };

const STATE_LABELS: Record<string, string> = {
  connected: "Connected",
  connecting: "Connecting…",
  prompting: "Waiting for you",
  reconnecting: "Reconnecting…",
  unreachable: "Unreachable",
  incompatible: "Incompatible",
};

const same = (a: Context, b: Context) =>
  a.name === b.name && a.ssh === b.ssh && a.command === b.command && a.description === b.description;

export function ContextsSettings({ initial, leaveGuard }: { initial?: string; leaveGuard: LeaveGuard }) {
  const { contexts: view, refresh } = useContexts();
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Context>(emptyContext);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [hosts, setHosts] = useState<{ alias: string }[]>([]);
  const [tests, setTests] = useState<Record<string, TestResult>>({});
  const [busy, setBusy] = useState<"" | "test" | "save" | "switch">("");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState("");
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const saved = (view?.contexts ?? []).filter((context) => context.name !== "local");
  const stored = saved.find((context) => context.name === selected);
  const original: Context = stored
    ? { name: stored.name, description: stored.description, ssh: stored.ssh, command: stored.command }
    : emptyContext();
  const creating = selected === "";
  // Right after a save or rename the list may not have caught up yet; that is not an edit.
  const dirty = (creating || !!stored) && !same(draft, original);
  const errors = useMemo(() => contextFieldErrors(draft), [draft]);
  const invalid = Object.keys(errors).length > 0;

  useEffect(() => {
    Service.LocalSSHHosts()
      .then((result) => setHosts(result.hosts ?? []))
      .catch(() => undefined);
  }, []);
  // Pick what to show once the contexts arrive: the one asked for, else the first, else a new one.
  useEffect(() => {
    if (!view || selected !== null) return;
    const first = saved.find((context) => context.name === initial) ?? saved[0];
    open(first ? first.name : "");
  }, [view]);

  const open = (name: string) => {
    const item = saved.find((context) => context.name === name);
    setSelected(item ? item.name : "");
    setDraft(
      item ? { name: item.name, description: item.description, ssh: item.ssh, command: item.command } : emptyContext(),
    );
    setTouched({});
    setError("");
  };
  const leave = (next: () => void) => {
    if (dirty) setPendingLeave(() => next);
    else next();
  };
  useEffect(() => {
    leaveGuard.current = leave;
    return () => {
      leaveGuard.current = null;
    };
  });

  const test = async () => {
    setTouched({ name: true, ssh: true, command: true });
    if (invalid) return;
    setBusy("test");
    setError("");
    const at = new Date().toISOString();
    try {
      const result = await Service.TestContext(draft);
      const text = `Reached devt-tunnel ${result.daemonVersion || "(unknown version)"} · API ${result.apiVersion}`;
      setTests((current) => ({ ...current, [draft.name]: { ok: true, text, at } }));
    } catch (reason) {
      setTests((current) => ({ ...current, [draft.name]: { ok: false, text: errorText(reason), at } }));
    } finally {
      setBusy("");
    }
  };
  const save = async () => {
    setTouched({ name: true, ssh: true, command: true });
    if (invalid || !dirty) return;
    setBusy("save");
    setError("");
    try {
      await Service.SaveContext(draft, creating ? "" : (selected ?? ""));
      setSelected(draft.name);
      refresh();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy("");
    }
  };
  const switchTo = async (name: string) => {
    setBusy("switch");
    setError("");
    try {
      await Service.SwitchContext(name);
      refresh();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy("");
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mac = navigator.platform.startsWith("Mac");
      if (shortcutAction(event, mac) !== "save" || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      void save();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const active = view?.active ?? "local";
  const field = (name: keyof ContextFieldErrors) => (touched[name] || draft[name] ? errors[name] : undefined);
  const lastTest = draft.name ? tests[draft.name] : undefined;
  const live = stored ? view?.contexts?.find((context) => context.name === stored.name) : undefined;

  return (
    <div className="contexts-settings">
      <PageIntro
        actions={
          <button className="primary" onClick={() => leave(() => open(""))}>
            <PlusGlyph />
            Add context
          </button>
        }
      >
        A context is another machine running devt-tunnel. The app reaches it through your local OpenSSH client, so your
        keys, agents and jump hosts work as they do in a terminal.
      </PageIntro>
      <div className="context-settings-layout">
        <div className="card context-list" role="list">
          <div className="context-list-row context-list-local" role="listitem">
            <div className="context-list-head">
              <span className="context-dot context-connected" aria-hidden="true" />
              <strong>Local</strong>
              {active === "local" ? (
                <StatusPill tone="info">Active</StatusPill>
              ) : (
                <button className="small-button" disabled={busy === "switch"} onClick={() => void switchTo("local")}>
                  <SwitchGlyph />
                  Switch
                </button>
              )}
            </div>
            <span>This machine</span>
          </div>
          {saved.map((context) => (
            <button
              className="context-list-row"
              role="listitem"
              aria-current={selected === context.name || undefined}
              key={context.name}
              onClick={() => selected !== context.name && leave(() => open(context.name))}
            >
              <span className="context-list-head">
                <span
                  className={`context-dot context-${context.name === active ? context.state || "idle" : "idle"}`}
                  aria-hidden="true"
                />
                <strong>{context.name}</strong>
                {context.name === active && <StatusPill tone="info">Active</StatusPill>}
              </span>
              {context.description && <span>{context.description}</span>}
              <small className="mono">{context.ssh}</small>
              {tests[context.name] && (
                <small className={tests[context.name].ok ? "ok-text" : "error-text"}>
                  {tests[context.name].ok ? "✓ Test passed" : "✕ Test failed"}
                </small>
              )}
            </button>
          ))}
          {creating && (
            <div className="context-list-row context-list-new" aria-current="true" role="listitem">
              <span className="context-list-head">
                <strong>{draft.name || "New context"}</strong>
              </span>
              <small>Not saved yet</small>
            </div>
          )}
          {saved.length === 0 && !creating && <p className="muted context-list-empty">No remote contexts yet.</p>}
        </div>
        <form
          className="card context-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="context-form-head">
            <div>
              <h2>{creating ? "New context" : selected}</h2>
              {stored && (
                <p className="muted">
                  {stored.name === active ? (
                    <>
                      <span className={`context-dot context-${live?.state || "idle"}`} aria-hidden="true" />{" "}
                      {STATE_LABELS[live?.state ?? ""] ?? "Active"}
                      {live?.daemonVersion && ` · devt-tunnel ${live.daemonVersion}`}
                    </>
                  ) : (
                    "Not connected"
                  )}
                </p>
              )}
            </div>
            <div className="actions">
              {dirty && <span className="unsaved-pill">Unsaved changes</span>}
              {stored && stored.name !== active && (
                <button
                  type="button"
                  disabled={dirty || busy !== ""}
                  title={dirty ? "Save your changes first" : undefined}
                  onClick={() => void switchTo(stored.name)}
                >
                  <SwitchGlyph />
                  {busy === "switch" ? "Switching…" : "Switch to this context"}
                </button>
              )}
            </div>
          </div>
          {stored && stored.name === active && live?.state && live.state !== "connected" && live.lastStderr && (
            <div className="context-stderr">
              <strong>{live.commandNotFound ? "devt-tunnel was not found on the remote machine." : "SSH said:"}</strong>
              {live.commandNotFound && <span> Set Remote command to its absolute path.</span>}
              <pre>{live.lastStderr}</pre>
            </div>
          )}
          <div className="grid">
            <label className={`field ${field("name") ? "field-invalid" : ""}`}>
              <span>Name</span>
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                onBlur={() => setTouched({ ...touched, name: true })}
                placeholder="prod"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={!!field("name")}
                autoFocus={creating}
              />
              {field("name") ? (
                <small className="error-text">{field("name")}</small>
              ) : (
                <small>Shown in the context switcher.</small>
              )}
            </label>
            <label className="field">
              <span>Description</span>
              <input
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                placeholder="Production jump box"
              />
              <small>Optional.</small>
            </label>
          </div>
          <label className={`field ${field("ssh") ? "field-invalid" : ""}`}>
            <span>SSH destination</span>
            <input
              className="mono"
              list="context-ssh-hosts"
              value={draft.ssh}
              onChange={(event) => setDraft({ ...draft, ssh: event.target.value })}
              onBlur={() => setTouched({ ...touched, ssh: true })}
              placeholder="prod-box, user@host or ssh://user@host:2222"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!field("ssh")}
            />
            <datalist id="context-ssh-hosts">
              {hosts.map((host) => (
                <option value={host.alias} key={host.alias} />
              ))}
            </datalist>
            {field("ssh") ? (
              <small className="error-text">{field("ssh")}</small>
            ) : (
              <small>Pick one of {hosts.length || "your"} ~/.ssh/config aliases or type a destination.</small>
            )}
          </label>
          <label className={`field ${field("command") ? "field-invalid" : ""}`}>
            <span>Remote command</span>
            <input
              className="mono"
              value={draft.command}
              onChange={(event) => setDraft({ ...draft, command: event.target.value })}
              onBlur={() => setTouched({ ...touched, command: true })}
              placeholder="devt-tunnel"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!field("command")}
            />
            {field("command") ? (
              <small className="error-text">{field("command")}</small>
            ) : (
              <small>Leave empty to run devt-tunnel from the remote PATH, or give an absolute path.</small>
            )}
          </label>
          {lastTest && (
            <div className={`context-test ${lastTest.ok ? "context-test-ok" : "context-test-error"}`} role="status">
              <strong>{lastTest.ok ? "✓ Connection works" : "✕ Connection failed"}</strong>
              <span className="muted"> · {relativeTime(lastTest.at, Date.now())}</span>
              <pre>{lastTest.text}</pre>
            </div>
          )}
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="actions context-form-actions">
            <div>
              {stored && (
                <button
                  type="button"
                  className="danger"
                  disabled={busy !== ""}
                  onClick={() => setDeleting(stored.name)}
                >
                  <TrashGlyph />
                  Delete
                </button>
              )}
            </div>
            <div className="actions">
              {dirty && !creating && (
                <button type="button" disabled={busy !== ""} onClick={() => open(selected ?? "")}>
                  Revert
                </button>
              )}
              <button type="button" disabled={invalid || busy !== ""} onClick={() => void test()}>
                <PulseGlyph />
                {busy === "test" ? "Testing…" : "Test connection"}
              </button>
              <button type="submit" className="primary" disabled={invalid || !dirty || busy !== ""}>
                {busy === "save" ? "Saving…" : creating ? "Add context" : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting}?`}
        description="The context is removed from this app. Tunnels on that server keep running."
        confirmLabel="Delete context"
        onCancel={() => setDeleting("")}
        onConfirm={async () => {
          await Service.DeleteContext(deleting);
          setDeleting("");
          setSelected(null);
          refresh();
        }}
      />
      <ConfirmDialog
        open={pendingLeave !== null}
        title="Discard unsaved changes?"
        description="Your context edits will be lost."
        confirmLabel="Discard changes"
        onCancel={() => setPendingLeave(null)}
        onConfirm={async () => {
          const next = pendingLeave;
          setPendingLeave(null);
          next?.();
        }}
      />
    </div>
  );
}
