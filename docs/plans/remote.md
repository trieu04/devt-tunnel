# Implementation plan: remote contexts

Design: [design/remote.md](../design/remote.md). Read it first; this plan does not repeat its rules. When this plan and the design disagree, the design wins: stop and report the conflict.

This file is a working plan for the `feat/remote` branch. Delete it in the last commit, as the other per-phase plans were.

## Ground rules

- Follow [CONTRIBUTING.md](../../CONTRIBUTING.md): Conventional Commits, `docs/` in step with behavior, and generated files committed.
- One commit per phase below, or per sub-step where marked. Each commit builds and passes its tests:
  - `go build ./...` (the root package needs `frontend/dist`; if it is missing, run `pnpm --dir frontend build` once).
  - `go vet ./internal/... ./cmd/...`
  - `go test ./internal/... ./cmd/...`
  - `pnpm --dir frontend test`
  - `pnpm --dir frontend exec tsc --noEmit`
  - `pnpm --dir frontend format:check`
- After changing a bound Go type or method in `internal/host`, run `wails3 task common:generate:bindings` and commit `frontend/bindings`. If `wails3` is unavailable, say so in the commit body and leave bindings for the reviewer. Do not hand-edit them.
- After changing CLI commands, run `go run ./internal/cli/gen` and commit `docs/cli/reference`.
- Match existing style: small files per concern, table-driven tests, no new dependencies unless a step says so.
- Do not change the JSON-RPC protocol beyond what a step names. `api.Version` stays the same: every addition is optional and additive.
- `internal/host` is the only package that may import Wails (see `internal/host/boundary_test.go`). New packages in this plan must not import it.

## Phase 1: contexts store (`internal/core/contexts`)

New package `internal/core/contexts`, with no Wails, no `platform` OS code and no network.

- `type Context struct { Name, Description, SSH, Command string }` with TOML tags `name`, `description`, `ssh`, `command`. `type File struct { Contexts []Context \`toml:"context"\` }`.
- `const Local = "local"` and `DefaultCommand = "devt-tunnel"`.
- `Validate(c Context) error` implements the rules in design § Store:
  - Name: `^[a-z0-9][a-z0-9._-]{0,62}$`, and not `local`.
  - SSH: not empty; not starting with `-`; characters limited to ASCII letters, digits and `._@:-`, or a bracketed IPv6 literal (`user@[::1]:22`).
  - SSH, `ssh://` form: parse with `net/url`. Only scheme, optional user (without password) and host, with an optional port of 1–65535, are allowed. Reject any path other than empty, and any query, fragment or opaque part. The stored value stays exactly as typed.
  - Command: empty (meaning `DefaultCommand`), an absolute path, or a bare name. Characters: ASCII letters, digits, `._-/`. No spaces and no leading `-`.
  - Names must be unique (case-sensitive; they are lowercase anyway).
- `Store` follows the pattern of `internal/core/config/store.go`:
  - `NewStore(path)`, `Load()`, `Update(func(*File) error)`.
  - Writes are atomic (temp file plus rename, mode 0600) and use hash-based outside-change detection, the same as `config.Store`.
  - A missing file loads as empty.
  - `Update` validates every context before writing.
- `Find(name) (Context, bool)`.
- `platform.ContextsFile()` returns `contexts.toml` next to `settings.toml` (see `internal/platform/paths.go`).
- Tests cover valid and invalid names, every SSH form (alias, `user@host`, `user@host:2222`, `[::1]`, `ssh://u@h:22`, and rejected variants: `-oProxyCommand=x`, `ssh://u:p@h`, `ssh://h/path`, `ssh://h?x`, port 0 and port 70000, spaces, `;`, `$`, a backtick), commands, duplicate names, round trip, and an outside-change conflict.

Commit: `feat(core): add contexts store`.

## Phase 2: transport

### 2a. SSH dialer in `internal/client`

- Add `Target`:

  ```go
  type Target struct {
      Socket string     // empty means platform.ControlSocket()
      SSH    *SSHTarget
  }
  type SSHTarget struct {
      Context     string   // name, for messages
      Destination string
      Command     string   // remote executable
      SSHPath     string   // empty: exec.LookPath("ssh")
      Env         []string // appended to os.Environ(); askpass vars from the app
      Options     []string // extra "-o" values, e.g. "BatchMode=yes", "ServerAliveInterval=15"
      NoStart     bool     // pass --no-daemon-start to dial-stdio
      Stderr      io.Writer // optional tee; the last line is always kept for errors
  }
  ```

- Add `DialTarget(ctx, Target, info) (*Client, error)`.
  - For `Socket`, it behaves exactly like `Dial`.
  - For `SSH`, it spawns `ssh -T [-o opt]... -- <dest> <command> daemon dial-stdio [--no-daemon-start]` with `exec.CommandContext`, then wraps stdin/stdout in a `net.Conn` adapter (`sshConn`).
    - `Read` comes from stdout, and `Write` goes to stdin.
    - `Close` closes stdin, kills the process, and waits for it.
    - `SetWriteDeadline` must work, because `Client.Call` uses it. Implement it with a timer that closes the conn when the deadline passes during a write, or by wrapping the pipe writes in `os.File` deadlines (`os.Pipe` files support deadlines on Unix).
  - Use the existing `dialManagement` path, refactored to accept a `net.Conn` factory, so the hello and version check are shared.
  - Skip `CheckPeer` and `CheckPrivateDir` for SSH.
- `DialTarget` checks `apiVersion` exactly as `Dial` does, and never runs `Ensure`'s start or replace logic for SSH.
- Errors: wrap failures in `*RemoteError{Context, Destination, ExitCode int, Stderr string /* last non-empty line */, Err error}` with `Error()` and `Unwrap()`. The exit code comes from `ssh`: 255 is an SSH failure, and 127 means the command was not found on the server. Add `client.TransportError` coverage so that an SSH process exiting mid-session counts as a transport error, because the app's reconnect relies on it.
- Unit tests:
  - `sshConn` over a fake command. Use the test binary itself as a helper process (`os.Args[0]` with an env switch, the standard `TestHelperProcess` pattern) that pipes stdin/stdout to a `net.Pipe` server speaking `daemon.hello`.
  - Exit 255 and exit 127 mapping, with the stderr last line.
  - The argv shape: `--` comes before the destination, and options come before `--`.

Commit: `feat(client): dial a daemon over ssh stdio`.

### 2b. `devt-tunnel daemon dial-stdio`

- A hidden cobra subcommand in `internal/cli/daemon.go`, `dial-stdio [--no-daemon-start]`:
  1. `client.Ensure` with `Info{Kind: "dial-stdio", ...}` and `DaemonPath: os.Executable()`, honouring `--no-daemon-start` (use `NoStart`). Close that management connection.
  2. Dial the socket raw with `net.Dialer`. `platform.CheckPeer` and `CheckPrivateDir` still apply on this side.
  3. Read the **first** line from stdin with a scanner bounded by `api.MaxMessageSize`. If it parses as a `daemon.hello` request whose `params.client.kind == "mcp"`, write one JSON-RPC error response (`api.Error` with kind `forbidden` or the closest existing kind; check `internal/api` for the right one, and do not add a kind), then exit 1. Otherwise write the line to the socket unchanged.
  4. Copy both directions with `io.Copy` until either side closes. Exit 0 on a clean EOF.
- It never prints to stdout except protocol bytes, and its diagnostics go to stderr.
- Tests in `internal/cli`:
  - Run `dial-stdio` in-process with a temporary `DTT_SOCKET` and a daemon started the way existing CLI tests start one (see `cli_test.go`). Write a hello on stdin and read the reply.
  - An MCP hello is refused.
  - Run `go run ./internal/cli/gen`. The command is hidden, so the reference should not change. Verify that.

Commit: `feat(cli): add hidden daemon dial-stdio`.

### 2c. e2e with a fake ssh

- In `internal/e2e`, add `remote_test.go`:
  - Build `devt-tunnel` and `devt-tunnel-askpass` as `cli_test.go` does.
  - Write a fake `ssh` shell script into a temp dir that is put first on `PATH`. It drops ssh options and `--`, ignores the destination, and `exec`s the remaining command with `DTT_SOCKET` set to a second socket (the "server").
  - Start two daemons (`local` and `server`) on separate sockets and config dirs.
  - Assert that a tunnel added through the SSH target (an ephemeral `command` tunnel such as `sleep 60` is enough, so no sshd is needed) appears in the server daemon's `config.overview` and not in the local one.
  - Assert that an MCP hello is refused.
  - Skip on Windows.

Commit: `test(e2e): reach a second daemon through fake ssh`.

## Phase 3: desktop app

This is the main phase. Split it into the commits listed.

### 3a. Host: per-context connections

Refactor `internal/host/service.go` so that the connection state belongs to a `conn` struct, and `Service` holds `local *conn` and `active *conn`. Today the fields are flat on `Service`: `client`, `clientGeneration`, `connectionErr`, `overview`, `settings`, `settingsLoaded`, `connect`, the reconnect loop and the log watch. Keep the existing behavior and tests for local unchanged.

- `conn` fields: `name` (`"local"` or the context name), `connector`, `client`, `generation`, `err`, `overview`, `settings`, `state` (`connecting|connected|prompting|reconnecting|unreachable|incompatible`), `lastStderr`, a `cancel` for its maintain loop, and `wg`.
- `maintainConnection` becomes a method on `conn`. Backoff and resync are unchanged. A remote conn keeps reconnecting only while it is active; switching away cancels it.
- `callContext` and `call` route to `s.active`. Add `callLocal` for local-only calls.
- **Always local**, through `callLocal` or the host:
  - `settings.setShortcut`, `settings.setUpdateChecks`, `CheckForUpdate` and update preferences.
  - `system.wake` and `system.focus`.
  - `RevealSecret` (laptop keychain), `RevealPath`, `RevealConfig`, `PickExecutable` and CLI install.
  - `startMarked` (`StartOnLaunch`) and Quit's shutdown.
  - `ListApprovals`, `DecideApproval`, `MCPHistory` and agent settings: MCP approvals are local only.
- Events: the handlers already ignore old-generation clients. Extend them so that events from a non-active remote conn are dropped. Local `EventPromptAdded` and `EventApprovalAdded` still raise dialogs while a remote context is active. Merge local pending prompts into the overview that the frontend receives: give each prompt a `context` field, or prefix its ID with `local:`/`ctx:<name>:`, and route `AnswerPrompt` by that prefix.
- `Shutdown` (⌘Q) stops local tunnels only, through the local conn, and closes the remote conn without calling `daemon.shutdown` on it.
- New bound methods:
  - `Contexts() ContextsView`: the list with `Local` first, plus `Active`, `Recent []string` and the state of the active conn.
  - `SwitchContext(name string) error`: closes the previous remote conn; for `local`, sets `active = local`; otherwise builds a remote conn (connector below), sets it active and starts its loop. It emits `context:changed` and `tunnels:changed`, and updates the recent list.
  - `SaveContext(c contexts.Context, previousName string) error` and `DeleteContext(name string) error` write through `contexts.Store`. Deleting the active context switches to Local first.
  - `TestContext(c contexts.Context) (ContextTest, error)` dials once with a 20 s timeout and returns daemon and API versions, or the `RemoteError` text.
- Remote connector: `client.DialTarget` with these settings:
  - `SSHPath` resolved with the same tool lookup as tunnels: `platform.Tools` and `PATH()`, falling back to `exec.LookPath("ssh")`.
  - `Options = ["ServerAliveInterval=15", "ServerAliveCountMax=3"]`.
  - The askpass `Env` from 3b.
- The recent list (at most 3, most recent first) is stored in the app's local state file under `platform.StateDir()`, for example `app-state.json`, written atomically. It is never stored in `contexts.toml`. Names that are no longer in `contexts.toml` are dropped.
- The window title is `devt-tunnel — <name>` for a remote context, set via the Wails window in `desktop.go`.
- Tests in `service_test.go` style, with fake connectors:
  - Switching routes calls to the remote fake.
  - Local-only methods always hit the local fake.
  - Events from an inactive conn are ignored.
  - A local prompt is visible while remote is active, and its answer goes to local.
  - Shutdown never sends `daemon.shutdown` to the remote fake.
  - The recent list caps at 3 and drops deleted names.
  - Deleting the active context switches to Local.

Commit: `feat(host): route calls to the active context`.

### 3b. Host: control-connection prompts

- `internal/host` creates one `askpass.Broker` (`askpass.NewBroker(helperPath, nil-safe secret store, s.askControl)`) at startup. `helperPath` uses the same lookup as `engine.askpassHelperPath()`. Move that helper to `platform`, or export it from `askpass`, rather than duplicating it.
- Check whether `Broker.answer` dereferences `b.secrets` when `reg.secret == ""`. Pass a no-op store if so.
- For each remote dial, call `broker.Register("ctx:"+name, "")` and pass the returned env as `SSHTarget.Env`. Call the release func when the conn closes.
- `askControl(ctx, prompt)` adds a pending prompt `{ID: "ctl:<n>", Prompt: {TunnelID: "ctx:<name>", Text, Kind}}` to a host-side list, sets the conn state to `prompting`, emits `askpass:prompt` and `tunnels:changed`, shows the main window, and waits for the answer or for `ctx`. `AnswerPrompt` routes `ctl:` IDs to this list. Cancel returns an error, so ssh fails.
- The overview the frontend receives includes host-side control prompts. Control prompts are visible whatever the active context is.
- Tests: a fake `Asker` path. Drive `askControl` directly, answer it through `AnswerPrompt`, and assert that the state goes back to connecting. Cancelling returns an error.

Commit: `feat(host): answer ssh prompts for remote contexts`.

### 3c. Frontend: switcher, states and title

- `api.ts`: add `onContextChanged`.
- Add a `useContexts()` hook that mirrors `Service.Contexts()` and refetches on `context:changed` and `tunnels:changed`.
- `app/ContextSwitcher.tsx`: the header dropdown described in design § Context switcher. It contains Local, then the Recent section (at most 3), then all contexts with state dots, then **Manage contexts…**, which opens `settings` with param `contexts`. A context with pending prompts shows a badge.
- Switching while the editor has unsaved changes asks first. Find how `EditorScreen` tracks dirty state; if it does not expose it, lift a `dirty` flag to `App` through a callback.
- A connection banner on the main window for `connecting`, `prompting`, `reconnecting` (content dimmed, actions disabled), `unreachable` (last stderr line and **Retry**, which calls `SwitchContext(name)` again), `incompatible`, and command-not-found (exit 127) with **Edit command**, which opens Settings → Contexts on that item.
- The header gets an accent border while remote (CSS class `remote` on `.app`, using existing tokens in `styles.css`).
- `PromptDialog`: when `prompt.tunnelId` starts with `ctx:`, the title is `<name> (<destination>) asks`. Otherwise it is unchanged, with the context appended when it is not Local.
- Tests (vitest): pure helpers for recent ordering, the banner text per state, and the prompt title.

Commit: `feat(frontend): add context switcher and connection states`.

### 3d. Frontend: Settings → Contexts

- A new page in `SettingsScreen.tsx`, `ContextsSettings.tsx`, following `McpSettings.tsx`/`BinariesSettings.tsx` patterns:
  - A list with name, description, destination and last test result, with Local as a fixed row.
  - The form has name, SSH destination, command and description. The destination is a combobox: use `Service.SSHHosts` **on the local conn** via a new local-only binding `LocalSSHHosts()`, or free text.
  - **Test connection**, **Save** and **Delete**. Delete uses `ConfirmDialog` with the "tunnels on that server keep running" text.
- Client-side validation mirrors Go's only for instant feedback. Go is authoritative.

Commit: `feat(frontend): manage contexts in settings`.

### 3e. Frontend: local-only controls and Forward to Local

- Expose `remote: boolean` (and the active name) to screens: pass it from `App`, or use a small context provider.
- Apply design § What is disabled. Each disabled control keeps its place with `title="Only available on Local"` and `disabled`:
  - Vault **Reveal** (`SettingsScreen.tsx` ≈ line 294).
  - **Browse…/Choose file…** in `BinariesSettings.tsx` (≈ line 115), and any picker in `screens/editor/*`.
  - Settings → MCP shows the notice instead of controls.
  - **Install command-line tool** is hidden.
  - **Reveal** in Binaries (`RevealPath`) is also disabled, since it opens a laptop path.
- In `TunnelsScreen.tsx` `ForwardEndpoint` (≈ line 905), for a remote context and a non-public endpoint, render the label as text and add **Forward to Local**, which calls a new binding `ForwardToLocal(tunnelID, listen string) (LocalForward, error)`:
  - Host side: parse the port from `listen`. Build a local `model.Tunnel` of SSH type with `host = context.SSH` and one local forward `port:127.0.0.1:port`. If that port is busy locally, use `auto`. Call `tunnel.runEphemeral` with `Detached: true` **on the local conn**.
  - Return the local ID and listen address, and show a toast with **Open**.
  - If a local tunnel already forwards to the same context and port, return it instead.
  - For an `ssh://` destination, convert it to `user@host` plus a port option for the model. Check how `model.Tunnel` SSH fields are shaped (`Host`, `Hostname`, `User`, `Port`) and use the alias field for alias destinations.
- The ⌘Q dialog text in `App.tsx` (`ConfirmDialog` "Quit devt-tunnel?") counts local active tunnels only (from the local overview, through a new `LocalActiveCount()` binding or a field in `ContextsView`). When contexts exist, it adds: "Tunnels on remote contexts keep running."
- Tests: vitest for the disabled-state helpers; Go tests for building the `ForwardToLocal` tunnel (alias, `user@host:port`, `ssh://`, busy port, reuse).

Commit: `feat(frontend): disable local-only controls and add Forward to Local`.

## Phase 4: CLI

### 4a. `--context` and routing

- Add a persistent `--context`/`-c` string flag in `root.go`. In `app.client()`:
  - With the flag empty, the behavior is unchanged.
  - With the flag set, load `contexts.toml`. An unknown name is a `UsageError` (exit 2) that lists the known names. `local` is accepted and means the local daemon.
  - Then `client.DialTarget` with an SSH target. Add `BatchMode=yes` when `a.noInput` is set or `!IsTerminal(os.Stdin)`. Set `NoStart` from `--no-daemon-start`. Tee stderr to `a.io.Err` when interactive.
- Map `RemoteError` to the exit codes in design § Errors: `ssh` missing or exit 127 → exit 8 `not_found`; exit 255 or an API mismatch → exit 7 `daemon`. Add hints that name the context. Look at `errors.go` for the existing kinds and the hint mechanism.
- `manageDaemon` (`daemon status|stop|restart`) uses the target too. For `restart`, starting a daemon is only possible through `dial-stdio`, which already Ensures.
- These reject `--context` with exit 2: `config edit`, `daemon run`, `daemon install` (when it exists), `daemon dial-stdio`, `completion`, `man`, `docs`, `mcp *`, `context *`. Add an annotation on those commands that a single check in `PersistentPreRunE` reads.
- JSON: every result and error object from a command that reached a daemon gets `"context": "<name>"` (`"local"` without the flag). Find the single place where JSON output is written (`output.go`) and add it there, not per command. Golden tests in `internal/cli/testdata` will change; update them deliberately.
- Human output: endpoint lines get a `<name>: ` prefix when remote. `addr` stays bare.
- Destructive confirmations (`rm`, `stop --all`, `group stop`, `daemon restart|stop`) name the context.
- `secret set` prompt text: `Store "<name>" on <context> (<dest>)` when remote.
- Strip terminal control sequences (C0 except `\t` and `\n`, ESC sequences, C1) from every daemon-provided string printed in human mode when remote. Find the existing output helpers and apply it centrally. `logs` already prints remote text, so it needs care. Keep ANSI colors that the CLI itself adds.
- Foreground holders (`forward`/`run` without `--detach`) on a remote context print the one-line hint about `--detach` on start.
- `daemon.hello` gets an optional `client.origin`: add `Origin *ClientOrigin` to `api.ClientInfo`, with `json:"origin,omitempty"` and fields `Transport`, `Context`, `Host`. Fill it for SSH targets in both the CLI and the app. In `internal/control`, record it in audit entries where the client kind and name are recorded now. It is optional, so the API version is unchanged.
- `doctor`: split checks into local (`ssh` on PATH and the like) and daemon checks. With `--context`, run the daemon checks through the target and label the local ones. Keep this small; if the split is not clean, reject `--context` for `doctor` and note it in the commit body.
- Tests: flag parsing, unknown context, rejected commands, the JSON `context` field, the BatchMode decision, the control-sequence stripper, and exit-code mapping, using the fake ssh from 2c through `PATH`.

Commit: `feat(cli): reach remote daemons with --context`.

### 4b. `context` commands

- `internal/cli/context.go` with `context ls|create|update|rm|show`, as in design § CLI.
  - `create` validates, saves, then (unless `--no-check`) dials once and prints the remote versions. If the check fails, the context **stays saved**, and the command exits with the mapped error and a hint to fix it with `context update`.
  - `rm` accepts several names and does not confirm (it is a local file only), but prints that tunnels keep running.
- JSON output for each, following `cli.md#output`.
- Regenerate `docs/cli/reference`. Add `docs/cli/contexts.md`: a short guide covering setup on the server, `context create`, `-c` usage, ControlPersist advice, the app's switcher and Forward to Local, and the limits (no MCP). Link it from `docs/cli/quickstart.md` or wherever the guides are indexed.
- Update `docs/design/remote.md` status to "implemented", except acceptance. Move the open acceptance items into `docs/roadmap.md` under "Later: headless servers".

Commit: `feat(cli): add context commands and guide`.

## Phase 5: wrap-up

- `mcp serve` and `mcp config` reject `--context` (covered in 4a; verify with a test).
- Run the full check list from Ground rules.
- Delete this plan file.
- Final commit: `docs: record remote contexts status`.

Native-window acceptance (design § Implementation plan, step 5) needs a person and a real server. Do not claim it; list it in the roadmap as open.

## Out of scope for this branch

- `daemon install` and login start, and `devt-tunnel-askpass` in standalone archives: separate roadmap groundwork items.
- Vault-answered passphrases for the control connection.
- Background connections to inactive contexts.
