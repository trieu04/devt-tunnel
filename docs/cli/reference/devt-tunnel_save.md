## devt-tunnel save

Promote an ephemeral tunnel to a saved definition

### Synopsis

Turn a running ephemeral tmp- tunnel into a saved tunnel, without restarting its process. Replaces copying a one-off ssh/ngrok/cloudflared command into configuration. Optional --profile puts it in an existing profile after promotion; saving does not pin it.

```
devt-tunnel save <tmp-id> --name N [flags]
```

### Examples

```
  devt-tunnel save tmp-123 --name staging-db
  devt-tunnel save tmp-123 --name staging-db --profile work --json
```

### Options

```
  -h, --help             help for save
      --name string      Name of the saved tunnel (required)
      --profile string   Put the promoted tunnel in an existing profile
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

