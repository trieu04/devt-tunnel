## devt-tunnel approvals deny

Deny a pending MCP request

### Synopsis

Deny an MCP request without granting permission. No terminal or confirmation code input is needed to deny. The request is fingerprint-bound, and deciding it never starts a tunnel. This command is also available as devt-tunnel deny.

```
devt-tunnel approvals deny <id> [flags]
```

### Examples

```
  devt-tunnel approvals deny ap_123
  devt-tunnel deny ap_123 --json
```

### Options

```
  -h, --help   help for deny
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

* [devt-tunnel approvals](devt-tunnel_approvals.md)	 - List pending MCP requests for a person

