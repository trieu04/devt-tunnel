## devt-tunnel run

Supervise a traditional tunnel command in the foreground

### Synopsis

Import ssh -N -L ..., ngrok http ... or cloudflared tunnel ... using the same importer as devt-tunnel import, then start an ephemeral tunnel and print its address when ready. SSH questions appear inline on a TTY. Inline credentials are rejected. --detach returns once ready. Background tunnels are detached, not pinned. They survive CLI exit until devt-tunnel stop. Foreground tunnels stop when the CLI exits or on Ctrl-C.

```
devt-tunnel run -- <cmd> [args...] [flags]
```

### Examples

```
  devt-tunnel run -- ssh -N -L 5433:127.0.0.1:5432 server1
  devt-tunnel run --detach -- ngrok http 3000
  devt-tunnel run --dry-run -- cloudflared tunnel --url http://localhost:3000
```

### Options

```
      --detach        Return once ready; the tunnel keeps running until devt-tunnel stop
      --dry-run       Print the evaluated command and findings without starting (auto ports need a concrete port for preview)
  -h, --help          help for run
      --name string   Display name (default: TYPE tunnel)
```

### Options inherited from parent commands

```
  -c, --context string     Run against a saved remote context
      --json               Write versioned JSON results and errors
      --no-color           Disable color (also NO_COLOR)
      --no-daemon-start    Do not start the daemon automatically
      --no-input           Never prompt for input
  -q, --quiet              Suppress informational diagnostics
      --timeout duration   Daemon connection and request timeout (default 10s)
```

### SEE ALSO

* [devt-tunnel](devt-tunnel.md)	 - Supervise and inspect development tunnels

