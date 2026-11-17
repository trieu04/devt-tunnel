## devt-tunnel context rm

Remove saved contexts

### Synopsis

Remove one or more client-side context entries. Tunnels already running on those servers keep running.

```
devt-tunnel context rm <name>... [flags]
```

### Examples

```
  devt-tunnel context rm old-prod
  devt-tunnel context rm lab staging --json
```

### Options

```
  -h, --help   help for rm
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

* [devt-tunnel context](devt-tunnel_context.md)	 - Manage local names for remote daemons

