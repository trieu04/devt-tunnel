import { useEffect, useMemo, useState } from "react";
import { Overview, Service } from "../../api";
import { localOnlyProps } from "../../app/remote";
import { PageIntro, SettingRow, SettingsSection, StatusPill, copyText, errorText, useFlash } from "./parts";
import { CopyGlyph, OpenFolderGlyph, RefreshGlyph } from "../../parts";

type Hosts = { configPath: string; hosts: { alias: string; source: string }[] | null; warnings: string[] | null };

export function ConfigFilesSettings({ overview, remote }: { overview: Overview; remote: boolean }) {
  const [hosts, setHosts] = useState<Hosts | null>(null);
  const [hostQuery, setHostQuery] = useState("");
  const [busy, setBusy] = useState<"" | "definitions" | "hosts">("");
  const [error, setError] = useState("");
  const [definitionsFlash, flashDefinitions] = useFlash();
  const [hostsFlash, flashHosts] = useFlash();
  const load = () =>
    Service.SSHHosts("")
      .then(setHosts)
      .catch((reason) => setError(errorText(reason)));
  useEffect(() => {
    void load();
  }, []);

  const copy = (path: string, flash: (message: string) => void) =>
    copyText(path).then(
      () => flash("Path copied"),
      () => flash("Cannot copy"),
    );
  const reloadDefinitions = async () => {
    setBusy("definitions");
    setError("");
    try {
      await Service.Reload();
      flashDefinitions("Reloaded");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy("");
    }
  };
  const reloadHosts = async () => {
    setBusy("hosts");
    setError("");
    try {
      await Service.ReloadSSHHosts();
      await load();
      flashHosts("Reloaded");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy("");
    }
  };

  const list = hosts?.hosts ?? [];
  const filtered = useMemo(() => {
    const query = hostQuery.trim().toLowerCase();
    return query ? list.filter((host) => host.alias.toLowerCase().includes(query)) : list;
  }, [list, hostQuery]);
  const sources = useMemo(() => [...new Set(list.map((host) => host.source).filter(Boolean))], [list]);
  const where = remote ? "on the remote machine" : "on this computer";

  return (
    <div className="settings-stack">
      <PageIntro>
        devT Tunnel keeps its tunnels in a plain text file and reads host aliases from your OpenSSH config. Edit either
        file in your own editor, then reload here.
      </PageIntro>
      {error && (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      )}

      <SettingsSection
        title="Tunnel definitions"
        description={`Tunnels, profiles and groups, stored ${where}.`}
        aside={
          overview.configError ? (
            <StatusPill tone="error">Has errors</StatusPill>
          ) : (
            <StatusPill tone="ok">Loaded</StatusPill>
          )
        }
      >
        <SettingRow title="File" description={<span className="mono path">{overview.configPath || "—"}</span>} stacked>
          <button
            {...localOnlyProps(remote)}
            onClick={() => Service.RevealConfig().catch((reason) => setError(errorText(reason)))}
          >
            <OpenFolderGlyph />
            Show in folder
          </button>
          <button disabled={!overview.configPath} onClick={() => void copy(overview.configPath, flashDefinitions)}>
            <CopyGlyph />
            Copy path
          </button>
          <button className="outline-strong" disabled={busy !== ""} onClick={() => void reloadDefinitions()}>
            <RefreshGlyph />
            {busy === "definitions" ? "Reloading…" : "Reload"}
          </button>
          {definitionsFlash && (
            <span className="ok-text flash" role="status">
              {definitionsFlash}
            </span>
          )}
        </SettingRow>
        {overview.configError && (
          <div className="config-error" role="alert">
            <strong>The file could not be read.</strong> Fix it in your editor, then reload.
            <pre>{overview.configError}</pre>
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        title="SSH config"
        description="Host aliases offered when you set up SSH tunnels and contexts."
        aside={
          hosts?.warnings?.length ? (
            <StatusPill tone="warning">
              {hosts.warnings.length} warning{hosts.warnings.length === 1 ? "" : "s"}
            </StatusPill>
          ) : hosts ? (
            <StatusPill tone="neutral">
              {list.length} host{list.length === 1 ? "" : "s"}
            </StatusPill>
          ) : null
        }
      >
        <SettingRow
          title="File"
          description={
            <>
              <span className="mono path">{hosts?.configPath || "—"}</span>
              {sources.length > 1 && <span> · also reads {sources.length - 1} included file(s)</span>}
            </>
          }
          stacked
        >
          <button disabled={!hosts?.configPath} onClick={() => hosts && void copy(hosts.configPath, flashHosts)}>
            <CopyGlyph />
            Copy path
          </button>
          <button className="outline-strong" disabled={busy !== ""} onClick={() => void reloadHosts()}>
            <RefreshGlyph />
            {busy === "hosts" ? "Reloading…" : "Reload hosts"}
          </button>
          {hostsFlash && (
            <span className="ok-text flash" role="status">
              {hostsFlash}
            </span>
          )}
        </SettingRow>
        {hosts?.warnings?.map((warning) => (
          <p className="setting-warning" key={warning}>
            {warning}
          </p>
        ))}
        <div className="host-list">
          {list.length > 8 && (
            <input
              type="search"
              placeholder={`Filter ${list.length} hosts`}
              aria-label="Filter hosts"
              value={hostQuery}
              onChange={(event) => setHostQuery(event.target.value)}
            />
          )}
          {hosts && list.length === 0 && <p className="muted">No Host entries were found.</p>}
          {filtered.length > 0 && (
            <ul>
              {filtered.map((host) => (
                <li key={`${host.source}:${host.alias}`} title={host.source}>
                  <span className="mono">{host.alias}</span>
                </li>
              ))}
            </ul>
          )}
          {list.length > 0 && filtered.length === 0 && <p className="muted">No host matches “{hostQuery}”.</p>}
        </div>
      </SettingsSection>
    </div>
  );
}
