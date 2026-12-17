import { useEffect, useState } from "react";
import { onSettingsChanged, openURL, Overview, Service } from "../../api";
import {
  PageIntro,
  SettingRow,
  SettingsSection,
  StatusPill,
  copyText,
  errorText,
  relativeTime,
  useFlash,
} from "./parts";
import { CopyGlyph, DownloadGlyph, KeyboardGlyph, LockGlyph, RefreshGlyph, TerminalGlyph } from "../../parts";

type Update = { available: boolean; latest: string; url: string };
type CLI = { supported: boolean; installed: boolean; link: string; onPath: boolean };

export function GeneralSettings({
  overview,
  remote,
  onOpen,
}: {
  overview: Overview;
  remote: boolean;
  onOpen: (page: string) => void;
}) {
  const [version, setVersion] = useState("");
  const [update, setUpdate] = useState<Update | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [checking, setChecking] = useState(false);
  const [checksEnabled, setChecksEnabled] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const [cli, setCli] = useState<CLI | null>(null);
  const [installing, setInstalling] = useState(false);
  const [cliError, setCliError] = useState("");
  const [flash, setFlash] = useFlash();
  const [, tick] = useState(0);

  useEffect(() => {
    const load = () => {
      Service.UpdateChecksEnabled().then(setChecksEnabled);
    };
    const off = onSettingsChanged(load);
    Service.CLIStatus().then(setCli);
    Service.AppVersion().then(setVersion);
    // Without forcing, this only returns a result the app already has.
    Service.CheckForUpdate(false)
      .then((info) => info.latest && setUpdate(info))
      .catch(() => undefined);
    load();
    const timer = setInterval(() => tick((n) => n + 1), 30000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);

  const toggleChecks = (enabled: boolean) => {
    setChecksEnabled(enabled);
    setUpdateError("");
    Service.SetUpdateChecks(enabled).catch((reason) => {
      setChecksEnabled(!enabled);
      setUpdateError(errorText(reason));
    });
  };
  const checkNow = () => {
    setChecking(true);
    setUpdateError("");
    Service.CheckForUpdate(true)
      .then((info) => {
        setUpdate(info);
        setCheckedAt(new Date().toISOString());
      })
      .catch((reason) => setUpdateError(errorText(reason)))
      .finally(() => setChecking(false));
  };
  const install = () => {
    setInstalling(true);
    setCliError("");
    Service.InstallCLI()
      .then(setCli)
      .catch((reason) => setCliError(errorText(reason)))
      .finally(() => setInstalling(false));
  };

  return (
    <div className="settings-stack">
      <PageIntro>How devT Tunnel runs on this computer, keeps itself up to date, and reaches your terminal.</PageIntro>

      <SettingsSection title="About">
        <SettingRow title="Version" description="The desktop app installed on this computer.">
          <span className="mono">{version || "…"}</span>
        </SettingRow>
        <SettingRow
          title="Updates"
          description={
            updateError ? (
              <span className="error-text">{updateError}</span>
            ) : checkedAt ? (
              `Checked ${relativeTime(checkedAt, Date.now())}.`
            ) : (
              "Asks GitHub for the latest release."
            )
          }
        >
          {update?.available ? (
            <StatusPill tone="info">Version {update.latest} available</StatusPill>
          ) : update?.latest ? (
            <StatusPill tone="ok">Up to date</StatusPill>
          ) : null}
          {update?.available && (
            <button className="primary" onClick={() => void openURL(update.url)}>
              <DownloadGlyph />
              Download
            </button>
          )}
          <button onClick={checkNow} disabled={checking}>
            <RefreshGlyph />
            {checking ? "Checking…" : "Check now"}
          </button>
        </SettingRow>
        <SettingRow
          title={<label htmlFor="setting-auto-update">Check automatically</label>}
          description="Look for a new release once a day. This is the only time devT Tunnel connects to the internet on its own."
        >
          <Switch id="setting-auto-update" checked={checksEnabled} onChange={toggleChecks} />
        </SettingRow>
      </SettingsSection>

      {!remote && cli?.supported && (
        <SettingsSection
          title="Command line"
          description="Script tunnels, run them from a terminal, or let agents use them."
        >
          <SettingRow
            title={
              <>
                <code>devt-tunnel</code> command
              </>
            }
            description={
              cliError ? (
                <span className="error-text">{cliError}</span>
              ) : cli.installed ? (
                <>
                  Linked at <code>{cli.link}</code>
                  {!cli.onPath && <span className="warning"> · add its folder to your PATH to use it by name</span>}
                </>
              ) : (
                "Adds a link to the command that ships inside the app."
              )
            }
          >
            {cli.installed ? (
              <>
                <StatusPill tone={cli.onPath ? "ok" : "warning"}>{cli.onPath ? "Installed" : "Not on PATH"}</StatusPill>
                <button
                  onClick={() =>
                    copyText(cli.link).then(
                      () => setFlash("Path copied"),
                      () => setFlash("Cannot copy"),
                    )
                  }
                >
                  <CopyGlyph />
                  {flash || "Copy path"}
                </button>
              </>
            ) : (
              <button className="primary" disabled={installing} onClick={install}>
                <TerminalGlyph />
                {installing ? "Installing…" : "Install command"}
              </button>
            )}
          </SettingRow>
        </SettingsSection>
      )}

      <SettingsSection title="Running in the background">
        <SettingRow
          title="Closing the window"
          description="Tunnels keep running while the tray icon is available. Use Stop all and quit from the tray or the app to end them."
        />
        <SettingRow title="Quick launch" description="Open the launcher from anywhere with the global shortcut.">
          <button onClick={() => onOpen("shortcuts")}>
            <KeyboardGlyph />
            Change shortcut
          </button>
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="Secrets">
        <SettingRow
          title="Storage"
          description={
            overview.keychainAvailable
              ? `Tokens and passphrases are kept in ${overview.keychainName}, never in the definitions file.`
              : "No system keyring is available, so secrets cannot be stored. Plaintext storage is not offered."
          }
        >
          <StatusPill tone={overview.keychainAvailable ? "ok" : "error"}>
            {overview.keychainAvailable ? overview.keychainName : "Unavailable"}
          </StatusPill>
          <button onClick={() => onOpen("vault")}>
            <LockGlyph />
            Open vault
          </button>
        </SettingRow>
      </SettingsSection>
    </div>
  );
}

export function Switch({
  id,
  checked,
  disabled,
  onChange,
}: {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      className="switch"
      checked={checked}
      disabled={disabled}
      aria-checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}
