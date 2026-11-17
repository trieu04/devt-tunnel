## devt-tunnel context

Manage local names for remote daemons

### Synopsis

Create and inspect saved SSH contexts used by --context. Contexts are stored on this client; removing one does not stop tunnels on that server.

```
devt-tunnel context [flags]
```

### Examples

```
  devt-tunnel context ls
  devt-tunnel context create prod --ssh prod-box
  devt-tunnel -c prod ls
```

### Options

```
  -h, --help   help for context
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
* [devt-tunnel context create](devt-tunnel_context_create.md)	 - Create and test a remote context
* [devt-tunnel context ls](devt-tunnel_context_ls.md)	 - List saved daemon contexts
* [devt-tunnel context rm](devt-tunnel_context_rm.md)	 - Remove saved contexts
* [devt-tunnel context show](devt-tunnel_context_show.md)	 - Show and test a context
* [devt-tunnel context update](devt-tunnel_context_update.md)	 - Update a saved context

