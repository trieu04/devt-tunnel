package cli

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"
	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/client"
	"github.com/trieu04/devt-tunnel/internal/daemon"
	"github.com/trieu04/devt-tunnel/internal/engine"
	"github.com/trieu04/devt-tunnel/internal/platform"
)

func init() { register(daemonCommand) }

func daemonCommand(a *app) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "daemon",
		Short:   "Control the per-user daemon",
		Long:    "Run or manage the per-user tunnel daemon. Stopping or restarting it stops all tunnels.",
		Example: "  devt-tunnel daemon status\n  devt-tunnel daemon restart --timeout 20s",
		Args:    cobra.NoArgs,
		RunE:    func(cmd *cobra.Command, _ []string) error { return cmd.Help() },
	}
	idle := daemon.DefaultIdleExit
	run := &cobra.Command{
		Use:     "run",
		Short:   "Run the daemon in the foreground",
		Long:    "Run the daemon in the foreground for service units and debugging. It exits after five idle minutes by default; --idle-exit 0 disables this.",
		Example: "  devt-tunnel daemon run\n  devt-tunnel daemon run --idle-exit 0",
		Args:    cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if idle < 0 {
				return usageError("invalid --idle-exit: must not be negative")
			}
			opts := daemon.Options{Version: a.options.Version, IdleExit: idle}
			if a.options.SecretStore != nil {
				opts.Engine = engine.Options{Secrets: a.options.SecretStore()}
			}
			if err := daemon.Run(cmd.Context(), opts); err != nil {
				return &daemonError{err}
			}
			return nil
		},
	}
	run.Flags().DurationVar(&idle, "idle-exit", idle, "Exit after idle duration; 0 disables idle exit")
	cmd.AddCommand(localOnly(run))
	noStart := false
	dialStdio := &cobra.Command{
		Use:    "dial-stdio",
		Hidden: true,
		Args:   cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			return a.dialStdio(cmd.Context(), cmd.InOrStdin(), cmd.OutOrStdout(), noStart)
		},
	}
	dialStdio.Flags().BoolVar(&noStart, "no-daemon-start", false, "Do not start the daemon automatically")
	cmd.AddCommand(localOnly(dialStdio))
	for _, name := range []string{"status", "stop", "restart"} {
		short, long := "Show daemon status", "Show the daemon version, API version, PID, connections and tunnel states without starting it."
		if name == "stop" {
			short, long = "Stop the daemon and all tunnels", "Stop the daemon and all tunnels, including their child processes. This replaces manually killing the daemon PID."
		}
		if name == "restart" {
			short, long = "Restart the daemon, stopping all tunnels", "Stop the daemon and all tunnels, then start the current daemon version. Also starts a daemon if none is running."
		}
		cmd.AddCommand(&cobra.Command{
			Use:     name,
			Short:   short,
			Long:    long,
			Example: "  devt-tunnel daemon " + name + "\n  devt-tunnel daemon " + name + " --json --timeout 20s",
			Args:    cobra.NoArgs,
			RunE: func(cmd *cobra.Command, _ []string) error {
				return a.manageDaemon(cmd.Context(), name)
			},
		})
	}
	return cmd
}

func (a *app) dialStdio(ctx context.Context, in io.Reader, out io.Writer, noStart bool) error {
	socket, err := platform.ControlSocket()
	if err != nil {
		return &daemonError{err}
	}
	path, err := os.Executable()
	if err != nil {
		return &daemonError{err}
	}
	management, err := client.Ensure(ctx, client.EnsureOptions{
		Socket: socket, Info: api.ClientInfo{Kind: "cli", Name: "dial-stdio", Version: a.options.Version},
		DaemonPath: path, NoStart: noStart,
	})
	if err != nil {
		return &daemonError{err}
	}
	_ = management.Close()

	conn, err := (&net.Dialer{}).DialContext(ctx, "unix", socket)
	if err != nil {
		return &daemonError{err}
	}
	defer conn.Close()
	if err := platform.CheckPeer(conn); err != nil {
		return &daemonError{err}
	}
	if err := platform.CheckPrivateDir(filepath.Dir(socket)); err != nil {
		return &daemonError{err}
	}

	reader := bufio.NewReaderSize(in, api.MaxMessageSize+1)
	first, err := reader.ReadBytes('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	if len(first) == 0 {
		return nil
	}
	if len(first) > api.MaxMessageSize {
		return fmt.Errorf("first protocol message exceeds %d bytes", api.MaxMessageSize)
	}
	if requestIsMCPHello(first) {
		var request api.Request
		_ = json.Unmarshal(first, &request)
		rpcErr := api.NewError(api.PolicyDenied, "MCP is not available over remote contexts")
		if encodeErr := json.NewEncoder(out).Encode(api.Response{JSONRPC: "2.0", ID: request.ID, Error: rpcErr}); encodeErr != nil {
			return encodeErr
		}
		return rpcErr
	}
	if _, err := conn.Write(first); err != nil {
		return err
	}

	inputErr := make(chan error, 1)
	go func() {
		_, copyErr := io.Copy(conn, reader)
		if unix, ok := conn.(*net.UnixConn); ok {
			_ = unix.CloseWrite()
		} else if copyErr != nil {
			_ = conn.Close()
		}
		inputErr <- copyErr
	}()
	_, outputErr := io.Copy(out, conn)
	_ = conn.Close()
	select {
	case err := <-inputErr:
		if err != nil && !errors.Is(err, net.ErrClosed) {
			return err
		}
	default:
	}
	if outputErr != nil && !errors.Is(outputErr, net.ErrClosed) {
		return outputErr
	}
	return nil
}

func requestIsMCPHello(line []byte) bool {
	var request api.Request
	if json.Unmarshal(line, &request) != nil || request.Method != api.DaemonHello {
		return false
	}
	var params api.HelloParams
	return json.Unmarshal(request.Params, &params) == nil && params.Client.Kind == "mcp"
}

func (a *app) manageDaemon(ctx context.Context, command string) error {
	item, err := a.selectedContext()
	if err != nil {
		return err
	}
	if item != nil {
		return a.manageRemoteDaemon(ctx, command)
	}
	a.daemonTargeted = true
	ctx, cancel := context.WithTimeout(ctx, a.timeout)
	defer cancel()
	socket, err := platform.ControlSocket()
	if err != nil {
		return &daemonError{err}
	}
	c, err := client.DialManagement(ctx, socket, a.info())
	if err != nil && command != "restart" {
		return &daemonError{err}
	}
	if c != nil {
		defer c.Close()
		if command == "status" {
			var status api.DaemonStatus
			if err = c.Call(ctx, api.DaemonStatusMethod, api.Empty{}, &status); err != nil {
				return err
			}
			if a.json {
				return a.writeJSON(map[string]any{
					"daemonVersion": status.DaemonVersion, "pid": status.PID,
					"daemonApiVersion": status.APIVersion, "active": status.Active,
					"connections": status.Connections, "tunnels": status.Tunnels,
				})
			}
			fmt.Fprintf(a.io.Out, "daemon %s (API %d), pid %d, active=%t, clients=%d\n", status.DaemonVersion, status.APIVersion, status.PID, status.Active, status.Connections)
			for _, tunnel := range status.Tunnels {
				fmt.Fprintf(a.io.Out, "%s\t%s\tpid=%d\t%s\n", tunnel.ID, tunnel.State, tunnel.PID, tunnel.Address)
			}
			return nil
		}
		if !a.json {
			a.diagnostic("Stopping daemon and all tunnels on %s.", a.contextName())
		}
		if err = c.Call(ctx, api.DaemonShutdown, api.ShutdownParams{ExpectedPID: c.Hello().PID}, nil); err != nil {
			return err
		}
		select {
		case <-c.Done():
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	if command == "restart" {
		path, err := os.Executable()
		if err != nil {
			return &daemonError{err}
		}
		c, err = client.Ensure(ctx, client.EnsureOptions{Socket: socket, Info: a.info(), DaemonPath: path})
		if err != nil {
			return &daemonError{err}
		}
		defer c.Close()
	}
	if a.json {
		return a.writeJSON(map[string]any{"status": command + " complete"})
	}
	_, err = fmt.Fprintln(a.io.Out, "daemon", command, "complete")
	return err
}

func (a *app) manageRemoteDaemon(ctx context.Context, command string) error {
	c, err := a.client(ctx)
	if err != nil {
		return err
	}
	requestCtx, cancel := context.WithTimeout(ctx, a.timeout)
	defer cancel()
	if command == "status" {
		var status api.DaemonStatus
		if err := c.Call(requestCtx, api.DaemonStatusMethod, api.Empty{}, &status); err != nil {
			return err
		}
		if a.json {
			return a.writeJSON(map[string]any{
				"daemonVersion": status.DaemonVersion, "pid": status.PID,
				"daemonApiVersion": status.APIVersion, "active": status.Active,
				"connections": status.Connections, "tunnels": status.Tunnels,
			})
		}
		fmt.Fprintf(a.io.Out, "daemon %s (API %d), pid %d, active=%t, clients=%d\n", a.remoteText(status.DaemonVersion), status.APIVersion, status.PID, status.Active, status.Connections)
		for _, tunnel := range status.Tunnels {
			fmt.Fprintf(a.io.Out, "%s\t%s\tpid=%d\t%s\n", a.remoteText(tunnel.ID), tunnel.State, tunnel.PID, a.endpointText(tunnel.Address))
		}
		return nil
	}
	if !a.json {
		a.diagnostic("Stopping daemon and all tunnels on %s.", a.contextName())
	}
	if err := c.Call(requestCtx, api.DaemonShutdown, api.ShutdownParams{ExpectedPID: c.Hello().PID}, nil); err != nil {
		return err
	}
	select {
	case <-c.Done():
	case <-requestCtx.Done():
		return requestCtx.Err()
	}
	_ = c.Close()
	a.conn = nil
	if command == "restart" {
		if _, err := a.client(ctx); err != nil {
			return err
		}
	}
	if a.json {
		return a.writeJSON(map[string]any{"status": command + " complete"})
	}
	_, err = fmt.Fprintln(a.io.Out, "daemon", command, "complete")
	return err
}
