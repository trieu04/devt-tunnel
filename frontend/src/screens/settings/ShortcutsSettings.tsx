import { Fragment, useEffect, useMemo, useState } from "react";
import { Overview, Service } from "../../api";
import {
  acceleratorFromEvent,
  acceleratorKeys,
  appShortcutConflict,
  defaultGlobalShortcut,
  SHORTCUT_GROUPS,
  SHORTCUTS,
} from "../../app/shortcuts";
import { PageIntro, SettingRow, SettingsSection, StatusPill, errorText, useFlash } from "./parts";
import { PlayGlyph, RecordGlyph, UndoGlyph } from "../../parts";

const isMac = () => navigator.platform.startsWith("Mac");

export function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="keys">
      {keys.map((key, index) => (
        <kbd key={`${key}-${index}`}>{key}</kbd>
      ))}
    </span>
  );
}

export function ShortcutsSettings({ overview }: { overview: Overview; remote: boolean }) {
  const mac = isMac();
  const fallback = defaultGlobalShortcut(mac);
  const current = overview.shortcut || fallback;
  const [recording, setRecording] = useState(false);
  const [held, setHeld] = useState<string[]>([]);
  const [captured, setCaptured] = useState("");
  const [hint, setHint] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [flash, setFlash] = useFlash();

  useEffect(() => {
    if (!recording) return;
    // Capture first so the app's own shortcuts and Escape-to-leave never see these keys.
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "keyup") {
        setHeld(modifierKeys(event, mac));
        return;
      }
      if (event.key === "Escape" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        setRecording(false);
        return;
      }
      const result = acceleratorFromEvent(event, mac);
      if (!result) {
        setHeld(modifierKeys(event, mac));
        return;
      }
      if ("error" in result) {
        setHint(result.error);
        return;
      }
      setCaptured(result.accel);
      setHint("");
      setHeld([]);
      setRecording(false);
    };
    const stop = () => setRecording(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("blur", stop);
    };
  }, [recording, mac]);

  const startRecording = () => {
    setCaptured("");
    setHint("");
    setError("");
    setHeld([]);
    setRecording(true);
  };
  const save = async (accel: string) => {
    setSaving(true);
    setError("");
    try {
      await Service.SetShortcut(accel);
      setCaptured("");
      setTyped("");
      setFlash(accel ? "Shortcut saved" : "Reset to default");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };

  const conflict = captured ? appShortcutConflict(captured, mac) : null;
  const registered = !overview.shortcutError;
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return SHORTCUTS.filter(
      (shortcut) =>
        !needle ||
        shortcut.label.toLowerCase().includes(needle) ||
        (mac ? shortcut.mac : shortcut.other).toLowerCase().includes(needle),
    );
  }, [query, mac]);

  return (
    <div className="settings-stack">
      <PageIntro>
        The global shortcut opens Quick launch from any app. The others work while the devT Tunnel window is in front.
      </PageIntro>

      <SettingsSection
        title="Global"
        aside={
          registered ? <StatusPill tone="ok">Active</StatusPill> : <StatusPill tone="error">Not registered</StatusPill>
        }
      >
        <SettingRow
          title="Quick launch"
          description={
            current === fallback ? (
              "Using the default shortcut."
            ) : (
              <>
                Default is <Keys keys={acceleratorKeys(fallback, mac)} />.
              </>
            )
          }
        >
          <Keys keys={acceleratorKeys(current, mac)} />
        </SettingRow>
        {overview.shortcutError && (
          <p className="setting-warning" role="alert">
            {overview.shortcutError} Another app may already use it; record a different one.
          </p>
        )}
        <div className={`shortcut-recorder ${recording ? "is-recording" : ""}`} aria-live="polite">
          {recording ? (
            <>
              <div className="shortcut-recorder-display">
                {held.length ? <Keys keys={held} /> : <span className="muted">Press the new shortcut…</span>}
              </div>
              <p className="muted">
                {hint || `Hold ${mac ? "⌘, ⌃ or ⌥" : "Ctrl, Alt or Super"} and press a key. Esc cancels.`}
              </p>
              <div className="actions">
                <button onClick={() => setRecording(false)}>Cancel</button>
              </div>
            </>
          ) : captured ? (
            <>
              <div className="shortcut-recorder-display">
                <Keys keys={acceleratorKeys(captured, mac)} />
              </div>
              {captured.toLowerCase() === current.toLowerCase() ? (
                <p className="muted">This is already the shortcut.</p>
              ) : conflict ? (
                <p className="warning">
                  {`While devT Tunnel is in front this replaces “${conflict.label}” (${mac ? conflict.mac : conflict.other}).`}
                </p>
              ) : (
                <p className="muted">Save to start using it everywhere.</p>
              )}
              <div className="actions">
                <button onClick={startRecording}>
                  <RecordGlyph />
                  Record again
                </button>
                <span className="actions">
                  <button onClick={() => setCaptured("")}>Cancel</button>
                  <button
                    className="primary"
                    disabled={saving || captured.toLowerCase() === current.toLowerCase()}
                    onClick={() => void save(captured)}
                  >
                    {saving ? "Saving…" : "Save shortcut"}
                  </button>
                </span>
              </div>
            </>
          ) : (
            <div className="actions">
              <span className="actions">
                <button className="primary" onClick={startRecording}>
                  <RecordGlyph />
                  Record new shortcut
                </button>
                <button disabled={saving || current === fallback} onClick={() => void save("")}>
                  <UndoGlyph />
                  Reset to default
                </button>
              </span>
              <span className="actions">
                {flash && (
                  <span className="ok-text flash" role="status">
                    {flash}
                  </span>
                )}
                <button disabled={!registered} onClick={() => void Service.ShowQuickLaunch()}>
                  <PlayGlyph />
                  Try it
                </button>
              </span>
            </div>
          )}
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <details className="shortcut-manual">
          <summary>Type an accelerator instead</summary>
          <form
            className="address"
            onSubmit={(event) => {
              event.preventDefault();
              if (typed.trim()) void save(typed.trim());
            }}
          >
            <input
              className="mono"
              value={typed}
              placeholder={mac ? "Cmd+Shift+Space" : "Ctrl+Shift+Space"}
              aria-label="Accelerator"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setTyped(event.target.value)}
            />
            <button type="submit" disabled={!typed.trim() || saving}>
              Save
            </button>
          </form>
          <small className="muted">
            Modifiers: {mac ? "Cmd, Ctrl, Alt (Option), Shift" : "Ctrl, Alt, Shift, Super"}. Keys: letters, digits,
            F1–F24, Space, Return, Tab, arrows.
          </small>
        </details>
      </SettingsSection>

      <SettingsSection
        title="In the app"
        aside={
          <input
            type="search"
            className="shortcut-search"
            placeholder="Search shortcuts"
            aria-label="Search shortcuts"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      >
        {visible.length === 0 && <p className="muted">No shortcut matches “{query}”.</p>}
        {SHORTCUT_GROUPS.map((group) => {
          const items = visible.filter((shortcut) => shortcut.group === group);
          if (!items.length) return null;
          return (
            <Fragment key={group}>
              <h3 className="eyebrow shortcut-group">{group}</h3>
              {items.map((shortcut) => (
                <div className="shortcut-row" key={shortcut.action}>
                  <span>{shortcut.label}</span>
                  <Keys keys={splitDisplay(mac ? shortcut.mac : shortcut.other, mac)} />
                </div>
              ))}
            </Fragment>
          );
        })}
      </SettingsSection>
    </div>
  );
}

function modifierKeys(event: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">, mac: boolean) {
  const keys: string[] = [];
  if (event.ctrlKey) keys.push(mac ? "⌃" : "Ctrl");
  if (event.altKey) keys.push(mac ? "⌥" : "Alt");
  if (event.shiftKey) keys.push(mac ? "⇧" : "Shift");
  if (event.metaKey) keys.push(mac ? "⌘" : "Super");
  return keys;
}

/** "⌘⇧V" → ["⌘", "⇧", "V"]; "Ctrl+Shift+V" → ["Ctrl", "Shift", "V"]; "↑ ↓" → ["↑", "↓"]. */
export function splitDisplay(value: string, mac: boolean): string[] {
  if (value.includes(" ")) return value.split(" ");
  if (!mac) return value.split("+");
  return [...value];
}
