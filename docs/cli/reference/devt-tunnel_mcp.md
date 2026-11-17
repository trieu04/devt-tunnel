## devt-tunnel mcp

Connect MCP clients through the policy-controlled adapter

### Synopsis

Serve MCP over stdio, print paste-ready client configuration, or review tool descriptions and schemas offline. The adapter uses the daemon's MCP policy, approvals and ownership; it does not grant MCP clients person-client privileges.

```
devt-tunnel mcp [flags]
```

### Examples

```
  devt-tunnel mcp config
  devt-tunnel mcp tools --json
  devt-tunnel mcp serve --name coding-agent
```

### Options

```
  -h, --help   help for mcp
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
* [devt-tunnel mcp config](devt-tunnel_mcp_config.md)	 - Print client configuration with this executable's absolute path
* [devt-tunnel mcp serve](devt-tunnel_mcp_serve.md)	 - Serve MCP JSON-RPC on stdin and stdout
* [devt-tunnel mcp tools](devt-tunnel_mcp_tools.md)	 - Review MCP tool descriptions, schemas and annotations

