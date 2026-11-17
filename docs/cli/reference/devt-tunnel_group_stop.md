## devt-tunnel group stop

Stop all members of a group

### Synopsis

Stop every tunnel belonging to a group.

```
devt-tunnel group stop <g> [flags]
```

### Examples

```
  devt-tunnel group stop backend
  devt-tunnel group stop backend --json
```

### Options

```
  -h, --help   help for stop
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

* [devt-tunnel group](devt-tunnel_group.md)	 - Operate on sets of tunnels together

