# Product

**Your tunnels and commands, one click away.**

devT Tunnel is a GUI app for managing tunnels and launching commands.

## Goals

- Start or stop any tunnel in one click or a few keystrokes, from the main window, the tray or a global quick launch.
- Create and edit tunnels without memorizing flags, starting from an `~/.ssh/config` host, a pasted command or manual input.
- See and manage every tunnel on the machine in one place, including those created outside the app. See [design/control-plane.md](design/control-plane.md).

The desktop app is the main product. Two other ways in feed the same registry:

- **`devt-tunnel`** complements the app: people and agents use it to create managed tunnels in place of plain `ssh`, `ngrok` or `cloudflared` commands.
- **MCP** is a secondary channel for agents to create tunnels. Policy decides what needs a person, who accepts it in the app.

Out of scope: bundling ssh/ngrok/cloudflared in installers, interactive shell sessions. Instead, the app helps set up a missing tool where it is first needed: it lists installs it finds, and can download a pinned, checksum-verified `cloudflared` when a person asks ([binaries design](design/binaries.md)). Tunnels on other machines are managed through [remote contexts](cli/contexts.md).

## Concepts

| Concept | Meaning |
|---|---|
| Tunnel | One supervised process with its configuration. Types: SSH, Cloudflared, ngrok, Command. |
| Forward | One port mapping of an SSH tunnel: `-L` (listen locally), `-R` (listen on the SSH host), `-D` (local SOCKS5). |
| Profile | Named configuration shared by its tunnels, such as the SSH config file (e.g. Work, Home, Client ABC). A tunnel uses at most one profile. |
| Group | Named set of tunnels started and stopped together (e.g. Backend stack). A tunnel can be in many groups, whatever its profile. |
| Secret | API key, tunnel token, SSH key passphrase or env value, kept in the OS keychain and referenced by name. |
| Ephemeral tunnel | A temporary tunnel from `devt-tunnel` or an agent. Not in `tunnels.toml`; removed when it stops; can be saved. |
| Holder | The client that opened a tunnel. It has no deadline and marks the tunnel as agent-opened or CLI-opened. A person's stop always wins. |

## Tunnel types

| Type | User configures | Runs |
|---|---|---|
| SSH | Host alias from SSH config or manual user/host/port/identity; forwards; flags (`-N -C -T -A -q -v`); `-o` options; extra args | `ssh <flags> -o … -L/-R/-D … <host>` |
| Cloudflared | Named tunnel (name, hostname, token secret) or quick tunnel; local service URL | `cloudflared tunnel run …` or `cloudflared tunnel --url …` |
| ngrok | Protocol, local address, domain, authtoken secret | `ngrok http <addr> --domain=<domain>` |
| Command | Command line, working directory, ready-log pattern; secrets as env vars | The command as written |

Forwards are always displayed as `listen → target` for every kind; the `-L/-R/-D` badge tells which side listens.

## States

`Stopped → Starting → Running`. `Running → Reconnecting → Running` when auto-reconnect is on and the process exits unexpectedly. `Starting → Failed` on error. A tunnel whose required secret is missing shows `Needs token` and cannot start; its action opens the Vault. Where no OS keychain is available, it shows `Keyring unavailable` instead.

## Flows

**Launch:** open the app, the tray or global quick launch → search by name, host or port → Enter starts or stops → if a secret is missing, add it in the Vault and the start retries → running: copy address, view log. No search result offers "create tunnel from host" for matching SSH config hosts.

**Create / edit:** New (⌘N), Edit (⌘E) or Duplicate → choose source (SSH config host, pasted command, manual) → configure forwards, flags, profile, groups → review live command preview and checks → Save or Save & start.

**Set up a tool:** the editor reports a missing binary → **Download** (cloudflared) or the install hint, in place → the check turns green → Save & start. Settings → Binaries lists every install found; one click switches between them or back to Auto.

Editor checks: resolved binary (with Download or an install hint when missing); host alias in the scanned SSH config; local listen ports (`-L`, `-D`) not used by another tunnel or process; shared ngrok/cloudflared targets reported separately; unsafe SSH flags; missing `-N` and keepalive warnings; required secret present.

## Screens

- **Layout:** the list's header holds the logo, the filter box and New tunnel. Every other screen (editor, settings) shares one header: logo, a borderless back arrow, the title, then that screen's actions; the logo and the arrow both lead home, asking first if there are unsaved changes. A bottom bar on every screen holds the context picker (its menu opens upward), the running count, the SSH config and the keychain.
- **Main:** sidebar of pages: the views (All, Running, Favorites) and one page per group, with one-click start/stop; a filter box; the tunnel list, where running tunnels show their address and endpoints and stopped ones stay one line until opened; detail panel (address, command, profile, groups, uptime, PID, log). A command tunnel's address is the first URL it prints.
- **Quick launch (⌘K / global):** one window, whichever way it opens; results grouped as tunnels, SSH hosts without a tunnel, actions; recently used first. Escape clears the search, then closes, wherever focus is.
- **Tray:** a popup with tabs All, Running and Favorites (the last tab is remembered), a filter, and a switch per tunnel; links to quick launch and main window. The tray is optional: without a tray host, closing the main window quits the app instead of leaving tunnels running invisibly.
- **Editor:** type selector; type-specific connection, with SSH jump hosts (ProxyJump hops in order, or connect directly past the config's ProxyJump); forwards (ports start empty, a host field takes a pasted `host:port`, each row can be duplicated); flags/options. A sidebar holds basics (name, which defaults to what the tunnel connects; profile; groups, with a new group made in place; favorite, start on launch, reconnect), the command preview and checks.
- **Profiles:** profile list; per profile: name, description, SSH config file, member tunnels (checking one moves it from its other profile), delete (tunnels are kept).
- **Groups:** group list with running counts; per group: name, description, Start all, Stop all, member tunnels, delete (tunnels are kept).
- **Vault:** secrets with kind, masked value, users, last use; reveal requires OS authentication.

A tunnel with no profile uses the default SSH config. Starting or stopping a group reports every failure together; a group's page lists its tunnels and acts on them, without combining with the views.

## Shortcuts

On Windows and Linux, ⌘ maps to Ctrl.

| Key | Action |
|---|---|
| ⌥Space (macOS), Ctrl+Alt+Space (Windows, Linux) | Global quick launch; a registration conflict is reported in the UI |
| ⌘K | Quick launch from the main window |
| ⌘F | Filter the tunnel list |
| ↵ / ⌘↵ (quick launch) | Start/stop / start and copy address |
| ⌘N / ⌘E | New / edit tunnel |
| ⌘C / ⌘L (quick launch) | Copy address / open log |
| ⌘⇧V | Create tunnel from pasted command |
| ⌘Q | Stop all and quit |
