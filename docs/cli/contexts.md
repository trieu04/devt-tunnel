# Remote contexts

A context lets the desktop app and CLI manage the `devt-tunnel` daemon for another machine over SSH. Nothing listens on a network port: the client runs `ssh -T HOST devt-tunnel daemon dial-stdio` and carries the normal control API over SSH standard input and output.

## Prepare the server

Install `devt-tunnel` for the SSH login user and make sure the command is on that user's non-interactive SSH `PATH`. No daemon setup is required; the first connection starts it on demand.

If the binary has another location, save its absolute path with `--command`:

```bash
devt-tunnel context create prod \
  --ssh prod-box \
  --command /opt/devt-tunnel \
  --description "Production server"
```

The SSH destination can be an alias from `~/.ssh/config`, `user@host[:port]`, a bracketed IPv6 destination, or `ssh://user@host:port`. The connection test prints the remote daemon and API versions. If it fails, the context remains saved:

```bash
devt-tunnel context update prod --ssh new-prod-box
devt-tunnel context show prod
```

Use `--no-check` when creating a context that is temporarily offline.

## Run commands remotely

Remote selection is explicit on every command. There is no current CLI context and no context environment variable:

```bash
devt-tunnel -c prod ls
devt-tunnel -c prod start database
devt-tunnel -c prod logs database -f
devt-tunnel -c prod forward internal-host 5433:5432
devt-tunnel -c prod stop --all
```

Without `--context` (or `-c`), commands always use Local. Human-readable endpoint output is prefixed with the context name; `addr` stays bare for command substitution. JSON results from daemon-backed commands include a `context` field.

A foreground `run` or `forward` depends on the SSH control session and stops if that session drops. Prefer `--detach` for `run`, or omit `--foreground` for `forward`, when it should keep running independently of the CLI.

SSH questions use `/dev/tty` on an interactive terminal. With redirected input or `--no-input`, the CLI enables OpenSSH batch mode instead.

## Make repeated CLI calls faster

Each CLI command opens one SSH session. OpenSSH multiplexing avoids a new authentication and network handshake for every call. For example:

```sshconfig
Host prod-box
    HostName prod.example.com
    User deploy
    ControlMaster auto
    ControlPersist 5m
    ControlPath ~/.ssh/control-%C
```

The system `ssh` binary is used, so aliases, agents, `ProxyJump`, host-key checking and the rest of `~/.ssh/config` continue to apply.

## Use the desktop app

The app reads the same `contexts.toml`. Choose a context from the header switcher, or manage entries under **Settings → Contexts**. The app always starts on Local and clearly marks a remote selection.

A remote tunnel's loopback endpoint is on the server, not the laptop. Use **Forward to Local** on that endpoint to create a separate Local forward, then open the resulting local address.

## Limits and cleanup

- MCP is local-only. `mcp serve` and `mcp config` reject `--context`.
- `config edit`, local daemon installation/run commands, documentation generation and context-management commands are also local-only.
- Removing a context only removes the client-side entry. Tunnels on that server keep running.
- The server must already have `devt-tunnel`; contexts do not install or upgrade it.

List or remove entries with:

```bash
devt-tunnel context ls
devt-tunnel context rm old-prod
```
