## devt-tunnel context ls

List saved daemon contexts

### Synopsis

List Local first, followed by saved remote contexts with their description, SSH destination and remote command.

```
devt-tunnel context ls [flags]
```

### Examples

```
  devt-tunnel context ls
  devt-tunnel context ls --json
```

### Options

```
  -h, --help   help for ls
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

