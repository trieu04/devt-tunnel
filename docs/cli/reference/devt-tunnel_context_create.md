## devt-tunnel context create

Create and test a remote context

### Synopsis

Save an SSH destination and remote devt-tunnel command, then connect once and print the remote daemon and API versions. A failed check leaves the context saved so it can be fixed with context update. --no-check only saves it.

```
devt-tunnel context create <name> [flags]
```

### Examples

```
  devt-tunnel context create prod --ssh prod-box
  devt-tunnel context create lab --ssh dev@lab:2222 --command /opt/devt-tunnel
  devt-tunnel context create offline --ssh offline --no-check
```

### Options

```
      --command string       Remote devt-tunnel executable (default "devt-tunnel")
      --description string   Short description
  -h, --help                 help for create
      --no-check             Save without connecting
      --ssh string           OpenSSH destination (required)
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

