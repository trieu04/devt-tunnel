## devt-tunnel context show

Show and test a context

### Synopsis

Show a context's fields and connect once to print the daemon and API versions. Local is the built-in context for this machine.

```
devt-tunnel context show <name> [flags]
```

### Examples

```
  devt-tunnel context show prod
  devt-tunnel context show local --json
```

### Options

```
  -h, --help   help for show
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

