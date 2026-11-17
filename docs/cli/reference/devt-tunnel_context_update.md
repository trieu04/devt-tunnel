## devt-tunnel context update

Update a saved context

### Synopsis

Change one or more fields of a saved remote context. Omitted flags keep their current values; run context show afterward to test the connection.

```
devt-tunnel context update <name> [flags]
```

### Examples

```
  devt-tunnel context update prod --ssh new-prod
  devt-tunnel context update prod --command /opt/devt-tunnel --description 'Production server'
```

### Options

```
      --command string       New remote executable (empty uses devt-tunnel)
      --description string   New description (empty clears it)
  -h, --help                 help for update
      --ssh string           New OpenSSH destination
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

