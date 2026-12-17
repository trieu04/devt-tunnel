package e2e

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/client"
	"github.com/trieu04/devt-tunnel/internal/core/model"
)

func TestRemoteDaemonThroughFakeSSH(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("fake ssh is a POSIX shell script")
	}
	bin := t.TempDir()
	cliBin := filepath.Join(bin, "devt-tunnel")
	for _, build := range []struct{ output, pkg string }{
		{cliBin, "../../cmd/devt-tunnel"},
		{filepath.Join(bin, "devt-tunnel-askpass"), "../../cmd/devt-tunnel-askpass"},
	} {
		if output, err := exec.Command("go", "build", "-o", build.output, build.pkg).CombinedOutput(); err != nil {
			t.Fatalf("build %s: %v\n%s", build.pkg, err, output)
		}
	}

	localRun, err := os.MkdirTemp("", "dtt-remote-local-")
	if err != nil {
		t.Fatal(err)
	}
	serverRun, err := os.MkdirTemp("", "dtt-remote-server-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(localRun); _ = os.RemoveAll(serverRun) })
	localSocket := filepath.Join(localRun, "ctl.sock")
	serverSocket := filepath.Join(serverRun, "ctl.sock")
	local := startRemoteTestDaemon(t, cliBin, localSocket, t.TempDir())
	server := startRemoteTestDaemon(t, cliBin, serverSocket, t.TempDir())
	defer local.Close()
	defer server.Close()

	fakeSSH := filepath.Join(bin, "ssh")
	script := `#!/bin/sh
while [ "$#" -gt 0 ]; do
  case "$1" in
    -T) shift ;;
    -o) shift 2 ;;
    --) shift; break ;;
    *) exit 64 ;;
  esac
done
shift
export DTT_SOCKET="$REMOTE_SOCKET"
exec "$@"
`
	if err := os.WriteFile(fakeSSH, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote, err := client.DialTarget(ctx, client.Target{SSH: &client.SSHTarget{
		Context: "prod", Destination: "prod-box", Command: cliBin, SSHPath: fakeSSH,
		Env: []string{"REMOTE_SOCKET=" + serverSocket},
	}}, api.ClientInfo{Kind: "cli", Name: "remote-e2e", Version: "dev"})
	if err != nil {
		t.Fatal(err)
	}
	defer remote.Close()

	tunnel := model.Tunnel{ID: "tmp-remote", Name: "Remote command", Type: model.TypeCommand, Command: &model.Command{Line: "sleep 60"}}
	var started api.RunEphemeralResult
	if err := remote.Call(ctx, "tunnel.runEphemeral", api.RunEphemeralParams{Tunnel: tunnel, Detached: true}, &started); err != nil {
		t.Fatal(err)
	}
	var remoteOverview, localOverview api.Overview
	if err := remote.Call(ctx, "config.overview", api.Empty{}, &remoteOverview); err != nil {
		t.Fatal(err)
	}
	if err := local.Call(ctx, "config.overview", api.Empty{}, &localOverview); err != nil {
		t.Fatal(err)
	}
	if !overviewHas(remoteOverview, started.ID) {
		t.Fatalf("remote overview does not contain %q", started.ID)
	}
	if overviewHas(localOverview, started.ID) {
		t.Fatalf("local overview contains remote tunnel %q", started.ID)
	}

	_, err = client.DialTarget(ctx, client.Target{SSH: &client.SSHTarget{
		Context: "prod", Destination: "prod-box", Command: cliBin, SSHPath: fakeSSH,
		Env: []string{"REMOTE_SOCKET=" + serverSocket},
	}}, api.ClientInfo{Kind: "mcp", Name: "remote-agent", Version: "dev"})
	var rpcErr *api.Error
	if !errors.As(err, &rpcErr) || rpcErr.Data.Kind != api.PolicyDenied {
		t.Fatalf("MCP dial error = %#v", err)
	}
}

func startRemoteTestDaemon(t *testing.T, cliBin, socket, root string) *client.Client {
	t.Helper()
	cmd := exec.Command(cliBin, "daemon", "run", "--idle-exit", "0")
	cmd.Env = append(os.Environ(),
		"DTT_SOCKET="+socket,
		"DEVT_TUNNEL_CONFIG_DIR="+filepath.Join(root, "config"),
		"DEVT_TUNNEL_STATE_DIR="+filepath.Join(root, "state"),
	)
	var output bytes.Buffer
	cmd.Stdout, cmd.Stderr = &output, &output
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	t.Cleanup(func() {
		select {
		case <-done:
		default:
			_ = cmd.Process.Kill()
			<-done
		}
	})
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	for {
		c, err := client.Dial(ctx, socket, api.ClientInfo{Kind: "cli", Name: "remote-e2e", Version: "dev"})
		if err == nil {
			t.Cleanup(func() {
				shutdown, stop := context.WithTimeout(context.Background(), 30*time.Second)
				defer stop()
				_ = c.Call(shutdown, api.DaemonShutdown, api.ShutdownParams{}, nil)
				_ = c.Close()
			})
			return c
		}
		select {
		case runErr := <-done:
			t.Fatalf("daemon exited: %v\n%s", runErr, &output)
		case <-ctx.Done():
			t.Fatalf("daemon did not start: %v\n%s", err, &output)
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func overviewHas(overview api.Overview, id string) bool {
	for _, tunnel := range overview.Tunnels {
		if tunnel.Tunnel.ID == id {
			return true
		}
	}
	return false
}
