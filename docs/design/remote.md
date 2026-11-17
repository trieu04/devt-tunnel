# Remote: managing a server from the desktop app

Status: proposed. Implements [Later: headless servers](../roadmap.md#later-headless-servers). Builds on [control-plane.md](control-plane.md) and [cli.md](cli.md).

## Goal

A tunnel that must run on a server (a jump box, a CI runner, a home server) is today started from a bare `ssh` session with a stray `ssh -L` or `cloudflared`, and nothing tracks it. `devt-tunnel` can already run headless on that server, but only a shell on the server can reach its daemon: the API listens only on a same-user Unix socket.

The core of this feature is the **desktop app**: from a laptop, a person picks a server in the header and works with its tunnels on the same screens they use locally. They can add, start, stop, read logs, answer prompts, and manage profiles, groups and secrets. The CLI gets the same reach through `--context`, built on the same transport, for scripts and terminals.

Requirements:

- The app manages a server with no shell steps after the server has `devt-tunnel` installed. Adding the server, the first connection (including host-key and password questions) and daily use all happen in the app.
- The person always knows which machine they are acting on.
- The server gets no listening port and no new authorization model.

Non-goals: MCP on a remote context; a multi-user or team server; syncing `tunnels.toml` between machines; installing `devt-tunnel` on the server from the app; reaching a daemon without SSH access.

## How a person uses it

1. **Add a server.** In the header dropdown, choose **Manage contexts…**, then **Add context**. Pick an alias from `~/.ssh/config` or type a destination, give it a name, and choose **Test connection**. Any SSH question (an unknown host key, a password, an OTP) appears in the app's usual prompt dialog, labelled with the destination. The test shows the server's `devt-tunnel` version, or a clear reason it failed.
2. **Switch to it.** Choose `prod` in the header dropdown. The Tunnels, Organize, Profiles, Groups and Vault screens now show the server's daemon. The header gets an accent border and the window title becomes `devt-tunnel — prod`.
3. **Work as usual.** Starting, stopping, editing, logs, history and orphans behave as they do on Local. A tunnel the server's `ssh` needs an answer for raises the same dialog. Its port listens on the server.
4. **Reach a server endpoint from the laptop.** On a `local` endpoint, **Forward to Local** creates an ordinary local forward through the context's SSH destination. That forward is a tunnel on Local, so **Open** works on it.
5. **Go back.** Choose `Local`, or a recent context, in the dropdown. Tunnels started on the server keep running there. Closing the app does not stop them.

## Architecture

```text
 laptop                                                       server (SSH login user)

 Desktop app ── internal/host ──┬── client: local ctl.sock
   header [ prod ▾ ]            │
                                └── client: ssh -T prod-box devt-tunnel daemon dial-stdio
                                      │  SSH_ASKPASS → host's askpass broker → prompt dialog
 devt-tunnel -c prod ls ────────────┤  (CLI: same transport, prompts on the TTY)
                                      ▼
                         ─────────── SSH ───────────►  devt-tunnel daemon dial-stdio
                                                          │ Ensure(): start or upgrade the daemon
                                                          │ dial ctl.sock, copy bytes both ways
                                                          ▼
                                                        devt-tunnel daemon  (unchanged)
```

This uses the same pattern as `docker system dial-stdio`. The client treats the SSH process's stdio as its `net.Conn`. Everything above the transport (hello, calls, events, errors) is unchanged, so every screen that works against the local daemon works against a remote one.

### Why SSH stdio

| Option | Verdict |
|---|---|
| **`ssh host devt-tunnel daemon dial-stdio`** | **Chosen.** No port is opened. Authorization is SSH login as the user, who could already run `devt-tunnel` on the server, so the daemon's same-user model holds. It uses the person's `~/.ssh/config`, agent, `ProxyJump` and multiplexing, as the [system binaries](../architecture.md#decisions) decision requires. The server starts its daemon on demand. |
| `ssh -L local.sock:remote ctl.sock` | Rejected. The daemon must already be running, the remote socket path differs per OS and `XDG_RUNTIME_DIR`, and a stale local socket survives the forward. |
| TCP listener with mTLS | Rejected for now. It opens a port, needs certificate issue and rotation, and adds a second authorization model. |
| Embedded Go SSH client | Rejected. It loses `ssh_config` semantics, as it would for tunnels. |

## Contexts

A context is a name for a daemon. `local` is this machine's socket. It always exists and cannot be edited or removed.

### Store

Contexts live in `contexts.toml`, beside `settings.toml`. Only clients read and write it (the app's `internal/host` and the CLI), never a daemon, which is why it is not a section of `settings.toml`. Writes are atomic and detect outside changes, like `config.Store`. The file holds no credentials and no current context.

```toml
[[context]]
name = "prod"                         # [a-z0-9][a-z0-9._-]{0,62}; "local" is reserved
description = "Home server"
ssh = "prod-box"                      # ssh_config alias, user@host[:port] or ssh://[user@]host[:port]
command = "devt-tunnel"               # executable on the server; default "devt-tunnel"
```

Validation follows the style of `checks.AgentSafe`:

- **`ssh`** must not start with `-`. It may contain only ASCII letters, digits and `._@:-`, or a bracketed IPv6 literal.
- **`ssh://[user@]host[:port]`**, the form `docker context` writes, is also accepted. It is parsed strictly: no path, query, fragment or password, and the port must be 1–65535. The value is stored as typed and passed to OpenSSH unchanged, because OpenSSH accepts `ssh://` destinations itself.
- **`command`** is an absolute path or a bare name, from the same character set plus `/`.

Both values are passed as separate argv elements after `--`, never through a local shell. The remote shell still parses `command`, so the character set is what keeps it to one word.

## Desktop app

### Context switcher

A dropdown in the header, left of search, shows the active context: `Local`, or the context's name with its destination underneath. The list has four parts, in order:

1. `Local`.
2. Up to three **Recent** contexts.
3. Every saved context, by name, each with a connection dot.
4. **Manage contexts…**, which opens Settings → Contexts.

The recent list is an app preference kept in the app's local state, never in `contexts.toml`. Removing a context drops it from the list.

- **What follows the switch:** every screen that reads a daemon. That is Tunnels, Organize, Profiles, Groups, Vault, Settings → Binaries, orphans, history and the editor. Quick launch (⌘K and the global shortcut) and the tray act on the active context; when it is not `Local`, both show the context's name in a header row.
- **What does not follow:**
  - App preferences (shortcut, update check, tray) stay in the local `settings.toml`.
  - The local connection stays open while a remote context is active, so local SSH prompts and MCP approvals still raise their dialogs.
  - Prompts from a remote daemon raise dialogs only while that context is active. The dropdown shows a badge on a context with pending prompts.
- **At launch** the app always opens on `Local`, as the CLI does without `--context`. The recent list makes the way back one click, but the app never starts by acting on a server. `StartOnLaunch` runs only on the local daemon.
- **Switching** closes the previous remote connection, which ends its SSH process. The app then resyncs from `config.overview`, as after a reconnect. If the editor has unsaved changes, the app asks first, because the draft belongs to the other daemon.
- **Visibility:** while a remote context is active, the header has an accent border and the window title is `devt-tunnel — prod`, so a glance or a screenshot shows the machine.

### Settings → Contexts

The page lists the contexts with name, description, destination and last test result, and has an **Add context** button. `Local` appears as a fixed row.

- **The form** has fields for name, SSH destination, remote command and description. The destination is a combobox of aliases from the **local** `~/.ssh/config`, and also takes free text.
- **Test connection** runs the same check as `context create` and shows the remote daemon and API versions or the `ssh` error. SSH questions appear in the prompt dialog (see [Control-connection prompts](#control-connection-prompts)).
- **Delete** asks first, and says that tunnels on that server keep running.

The page reads and writes `contexts.toml` through `internal/host`, not through a daemon.

### Control-connection prompts

The app never runs `ssh` with `BatchMode=yes`. It answers every SSH question itself, so a person does not need a terminal for the first connection.

- `internal/host` owns an `askpass.Broker`. It is the same package the daemon uses for tunnels, given an `Asker` that shows the app's prompt dialog. The control `ssh` is spawned with `SSH_ASKPASS=devt-tunnel-askpass`, `SSH_ASKPASS_REQUIRE=force` and a per-spawn token, as the daemon spawns tunnels.
- The dialog names the context and destination: `prod (prod-box) asks: Are you sure you want to continue connecting?`. A host-key prompt shows the fingerprint, as tunnel prompts do.
- These prompts come from the laptop's `ssh`, not from a daemon. They therefore appear no matter which context is active, like local prompts.
- Passphrases are not answered from the Vault in this version. The docs recommend a key in the agent.
- A prompt that nobody answers within the broker's 2-minute timeout fails the connection, which reports `unreachable` with the `ssh` message.

### What is disabled on a remote context

Disabled controls stay visible with the tooltip `Only available on Local`, so the layout does not shift between contexts.

| Control | Why | On remote |
|---|---|---|
| Vault **Reveal** | It reads the laptop's keychain after OS authentication, so it would show the wrong machine's value or nothing | Disabled. **Set value** and **Delete** work and name the server |
| **Browse… / Choose file…** for a tool path (Settings → Binaries) and any file picker in the editor (identity file, SSH config file) | The native dialog picks a laptop path | Disabled. The path field stays editable as text |
| **Open** on a `local` or `socks` endpoint | `127.0.0.1` on the laptop is not the server's loopback | Replaced by **Forward to Local**. **Copy address** works and is labelled with the context. `public` endpoints still open |
| Settings → **MCP** | No MCP on remote contexts | The page shows "MCP is configured per machine; switch to Local" and no controls |
| **Install command-line tool** (macOS) | It acts on the laptop | Hidden from the remote view, because it is an app preference |
| Global shortcut, update check | App preferences | Always local, unaffected |
| ⌘Q **Stop all and quit** | Quitting must not shut down a server's daemon | Stops local tunnels only, as today. The dialog says tunnels on remote contexts keep running |
| `system.wake`, `secrets.forget` on focus | These are events about the laptop | Sent to the local daemon only |

### Forward to Local

**Forward to Local** appears on a `local` endpoint of a running remote tunnel, for example `prod: 127.0.0.1:5433`. It starts an ordinary ephemeral forward on the **local** daemon, equivalent to `devt-tunnel forward --via <context ssh> 5433:127.0.0.1:5433`.

- The local port is the same as the remote one when it is free. Otherwise the local daemon picks a free port and shows which one it used.
- The new tunnel belongs to Local and shows a toast with **Open**. It stops when the person stops it, as any local tunnel does, and nothing on the server changes.
- If the endpoint was already forwarded, the button becomes **Open** and opens the existing local forward.

No new API is needed. The app calls the local daemon's `tunnel.runEphemeral` with `detached: true`, so the forward survives the app closing like other person-started tunnels. The values come from the remote tunnel's endpoint and the context's `ssh`.

### Connection lifecycle

`internal/host` keeps one `client.Client` per open context and routes every binding call to the active one. When the context changes, the frontend receives a `context.changed` event and refetches. Local-only bindings (preferences, Reveal, file dialogs, CLI install, Forward to Local) always go to the host or the local daemon.

- **One long-lived connection per active context.** The SSH process carries calls and events for as long as the context is active. The app adds `-o ServerAliveInterval=15 -o ServerAliveCountMax=3`, so a dead network is detected within about a minute.
- **States**, shown by the dropdown dot and by a banner on the main window:
  - `connecting`.
  - `connected`.
  - `prompting`: an SSH question is open in the dialog.
  - `reconnecting`: the last data stays visible but dimmed, and actions are disabled.
  - `unreachable`: shows the last `ssh` stderr line and a **Retry** button.
  - `incompatible`: shows both API versions.
- **Reconnect** follows the local client's backoff, only while the context is active. After a reconnect the app resyncs from `config.overview`. The app does not hold connections to inactive contexts in the background.
- **Not found on the server:** if the remote command exits 127, the banner says `devt-tunnel` was not found on `prod-box`. It links to the server install guide and offers **Edit command** for a non-`PATH` location.

## Transport

### Client side

`internal/client` gains a dialer, so `Dial`, `DialManagement` and `Ensure` no longer assume a socket path:

```go
type Target struct {
    Socket string     // local: today's behavior, peer and directory checks included
    SSH    *SSHTarget // remote: Destination, Command, Env (askpass), ExtraOpts
}
```

For `SSH`, the client spawns:

```text
ssh -T [opts] -- <destination> <command> daemon dial-stdio [--no-daemon-start]
```

- `ssh` is resolved from `PATH` in the CLI. The app uses the same lookup as tunnels, including `[tools]` and `loginShellPATH`. Tests put a fake `ssh` first on `PATH`; it runs `devt-tunnel daemon dial-stdio` locally with its own `DTT_SOCKET`.
- The app passes the askpass environment and the keepalive options. The CLI on a TTY lets `ssh` ask on `/dev/tty`. With `--no-input`, or with no TTY, it adds `-o BatchMode=yes`.
- The person's `ControlMaster`/`ControlPersist` settings are honoured, and the docs recommend them for the CLI, where each call is one SSH session. Supervised tunnels force `ControlMaster=no` because the daemon must own the forward's process; a control channel has no such need.
- `CheckPeer` and `CheckPrivateDir` are skipped for SSH targets. The equivalent check happens on the server, where `dial-stdio` connects to the socket as the same user.
- The laptop never starts its local daemon for a remote context, and does not run the version-replacement logic in `Ensure`. The remote `dial-stdio` uses its own binary's version and replaces its own idle daemon. The laptop checks only `apiVersion`, so a laptop and a server on different builds work together as long as the API matches.
- `api.MaxMessageSize` already bounds each line. The SSH process is killed when the client closes.

### Server side

`daemon dial-stdio` is a hidden command. It works in four steps:

1. Calls `client.Ensure` with the server's own socket and binary, honouring `--no-daemon-start`.
2. Closes that management connection.
3. Dials the socket raw.
4. Copies bytes in both directions until either side closes.

It does not parse or rewrite messages, so it cannot widen what the connection may do. The one exception is the MCP check below.

### No MCP on remote contexts

- `mcp serve` and `mcp config` reject `--context` with exit 2.
- `dial-stdio` refuses a connection whose `daemon.hello` declares `kind: "mcp"`. This is the only message it inspects, and it inspects only the first one.

An agent on the laptop can therefore reach a server's tunnels only by running the CLI with `--context`. The [threat model](control-plane.md#threat-model) already treats that as a person-equivalent shell.

### Errors

| Condition | App | CLI exit code / hint |
|---|---|---|
| `ssh` not found | `unreachable`: install OpenSSH | 8 `not_found` |
| `ssh` exits 255 (auth, host key, network) | `unreachable` with the last `ssh` stderr line | 7 `daemon`, hint `ssh <dest> true` |
| Remote exits 127 | "not found on server" banner with **Edit command** | 8 `not_found`, hint `context update NAME --command /path` |
| Remote API version differs | `incompatible` with both versions | 7 `daemon` |
| Connection drops | `reconnecting` | 7 `daemon`, as when a local daemon disappears |

No new error kind is needed. Messages and hints name the context.

## Behavior on a remote context

Every action means "on that machine". Most need nothing new; the rules below cover the rest. They apply to the app and the CLI alike.

| Area | Rule |
|---|---|
| Listen addresses | Forwards (`forward 5433:5432`, `run`, saved `-L`/`-D`) listen on the **server's** `127.0.0.1`, as `docker -p` binds on the remote engine. The app and human CLI output prefix endpoints with the context (`prod: 127.0.0.1:5433`). `addr` prints the bare address, and `--json` carries `context`. From the laptop, use **Forward to Local**. |
| SSH config and hosts | `hosts`, aliases, profiles and `ssh -G` resolve against the **server's** files. The editor's host picker shows the server's aliases. |
| Daemon-side settings | `[tools]`, `shell` and `[agent]` come from the **server's** `settings.toml`. In the app, they appear on the remote Settings screens. |
| Holders | Rule 5 is unchanged. Tunnels started from the app are pinned by a person and have no holder, so closing the app, switching context or losing the connection does not stop them. A CLI foreground tunnel stops when its SSH session drops, with no grace period; the CLI prints a hint to use `--detach`. |
| Tunnel prompts | These already travel over the API. The app answers them in its dialog, labelled with the context. The CLI's `start` on a TTY answers inline. |
| Secrets | **Set value** in the app, or `secret set` in the CLI, reads the value on the laptop and sends it over SSH to the server's keychain. The prompt names the target: `Store "ngrok" on prod (prod-box)`. If the server has no Secret Service, the existing `keyring_unavailable` applies, and the Vault screen says so. |
| Destructive confirmations | Deleting tunnels, stop all, group stop, daemon restart and daemon stop name the context in their confirmation, in the app and in the CLI. |
| Audit | `daemon.hello` gains an optional, self-declared `client.origin`: `{transport: "ssh", context, host}`, where `host` is the laptop's hostname. Audit records show it. Like `kind`, it is not authenticated. |

## CLI

The CLI shares the transport and the rules above. It exists for scripts, terminals and runbooks.

### Selection

There is no default context. A command goes remote only when it carries `--context NAME` (`-c NAME`); otherwise it talks to the local daemon, or to `DTT_SOCKET` in tests. There is no `context use` and no `DTT_CONTEXT`. A command read on its own, in shell history, a script or a runbook, therefore always shows which machine it acted on. An unknown name exits 2 and lists the known contexts. The app's active context has no effect on the CLI.

### Commands

| Command | Does |
|---|---|
| `devt-tunnel context ls` | Lists contexts with description and destination, `local` first |
| `devt-tunnel context create NAME --ssh DEST [--command PATH] [--description T] [--no-check]` | Adds a context, then connects once and prints the remote daemon and API versions, unless `--no-check` |
| `devt-tunnel context update NAME [--ssh …] [--command …] [--description …]` | Changes fields |
| `devt-tunnel context rm NAME…` | Removes contexts. Tunnels on those servers keep running |
| `devt-tunnel context show NAME` | Shows the fields and runs a connection test that prints the remote versions |
| `devt-tunnel daemon dial-stdio [--no-daemon-start]` | Hidden. Runs on the server; documented only as transport |

The app and the CLI edit the same `contexts.toml`. `--json` follows [cli.md](cli.md#output). Every result and error object from a command that reached a daemon gains an additive `context` field (`"local"` or the name), so scripts can check where a call went.

These commands reject `--context` with exit 2: `config edit` (it would open a local editor on a remote path), `daemon run`, `daemon install`, `completion`, `man`, `docs`, `mcp *` and `context *`. `config path` prints the server's path, labelled. `doctor` must be split into local and daemon checks during implementation.

## Threat model additions

| Threat | Mitigation | Limit |
|---|---|---|
| Someone reaches the daemon from the network | Nothing listens. The only path is an SSH login as that user | Anyone who can log in as that user can already run `devt-tunnel` there |
| An agent on the laptop uses MCP against a server | `mcp` rejects `--context`; `dial-stdio` refuses `kind: "mcp"` | An agent with a shell can run the CLI with `--context`, just as it can run `ssh` |
| Argument injection through `contexts.toml` | Strict character sets, argv after `--`, no local shell | `contexts.toml` is owned by the same user, who can run `ssh` anyway |
| A spoofed host-key or password prompt in the app | Control prompts come only from the host's own broker with a per-spawn token, and the dialog names the context and destination | A person can still accept a fingerprint without checking it |
| A compromised server attacks the laptop client | Each line is size-bounded. The app renders remote strings only as text; the CLI strips terminal control sequences from every remote string it prints. Remote data never selects a local file, binary or command. Forward to Local takes only a port from the remote tunnel; the destination comes from `contexts.toml` | A malicious server can still lie about its own tunnels |
| A secret meant for one machine lands on another | Secret prompts name the context; Reveal only ever reads the laptop | A person can still confirm without reading |
| Acting on the wrong machine | The app starts on `Local`, marks a remote context in the header and title, and names the context in destructive confirmations. The CLI needs `--context` on every remote command | A person can still pick the wrong item in the dropdown |

The note in [control-plane.md](control-plane.md#threat-model) still holds: policy protects the MCP route, not against a shell.

## Implementation plan

The app is the main consumer, so it comes before the CLI surface. The CLI's `context create` is still needed early, for tests and for headless setup.

1. **Groundwork from the roadmap:** the headless Linux exit test; `devt-tunnel-askpass` in the standalone archives; `daemon install` for login start. A remote context is not useful until the server side runs without a desktop.
2. **Transport:** `client.Target`, the SSH dialer with askpass environment and keepalives, and `daemon dial-stdio` with the MCP refusal. Unit tests over `net.Pipe`. An `internal/e2e` test uses the fake `ssh` on `PATH` and two daemons on separate `DTT_SOCKET`s, and asserts that a tunnel started through `prod` appears only in `prod`'s list.
3. **App:**
   - `contexts.toml` store.
   - Per-context clients, routing and the askpass broker in `internal/host`.
   - Header dropdown with recent contexts, and Settings → Contexts with Test connection.
   - The disabled-control table, Forward to Local, connection states and reconnect, and the ⌘Q wording.
   - Server-mode browser tests for switching, disabled controls and connection states. Native-window checks for the prompt dialog, the title and ⌘Q.
4. **CLI:**
   - `--context`/`-c` and the `context` commands.
   - The `context` field in JSON, local-only refusals, control-sequence stripping and `client.origin`.
   - Regenerate the CLI reference and add a `docs/cli/contexts.md` guide.
5. **Acceptance:** in the native app, against a real Linux server over SSH with `ProxyJump`:
   - Add the server and accept its host key in the dialog, with no terminal.
   - Start a tunnel on the server, read its logs, and answer one of its prompts.
   - Use Forward to Local and open the endpoint.
   - Drop the network and see `reconnecting`, then recovery. The tunnel is still running on the server.
   - Run mismatched builds with the same API.
   - See a local MCP approval appear while `prod` is active.
   - Run `devt-tunnel -c prod ls` with `ControlPersist`.

## Decisions

| # | Decision | Consequence |
|---|---|---|
| X1 | SSH stdio (`daemon dial-stdio`) is the only transport | No listening port. Authorization stays SSH login plus the same-user socket |
| X2 | The CLI has no default or current context; going remote needs `--context` on every command | No `context use` and no `DTT_CONTEXT`. History and scripts always show the target |
| X3 | No MCP on remote contexts | `mcp` rejects `--context`; `dial-stdio` refuses `kind: "mcp"` |
| X4 | The app switches context from a header dropdown, always opens on `Local`, and disables local-only controls such as Reveal | Recent contexts make switching back quick |
| X5 | `ssh://[user@]host[:port]` is accepted beside aliases and `user@host[:port]` | Contexts copied from `docker context` work as typed |
| X6 | A CLI foreground tunnel on a remote context stops when the SSH session drops, with no grace period | Rule 5 is unchanged; the CLI hints at `--detach` |
| X7 | The desktop app is the primary client; the CLI shares its transport | The app is built before the CLI surface, and acceptance runs in the native app |
| X8 | The app answers the control connection's SSH prompts in its own dialog through an `askpass.Broker` in `internal/host`, instead of using `BatchMode=yes` | Adding a server and the first connection need no terminal |
| X9 | **Forward to Local** replaces **Open** on a remote `local` endpoint | A server's endpoint is reachable from the laptop with one click, using the existing local forward |
