package client

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/trieu04/devt-tunnel/internal/api"
)

func TestSSHArgs(t *testing.T) {
	got := sshArgs(SSHTarget{Destination: "prod", Command: "/opt/devt-tunnel", Options: []string{"BatchMode=yes", "ServerAliveInterval=15"}, NoStart: true})
	want := []string{"-T", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=15", "--", "prod", "/opt/devt-tunnel", "daemon", "dial-stdio", "--no-daemon-start"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("args = %#v", got)
	}
}

func TestDialTargetSSH(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell helper")
	}
	dir := t.TempDir()
	argsPath := filepath.Join(dir, "args")
	helloPath := filepath.Join(dir, "hello")
	script := writeExecutable(t, dir, "ssh", `#!/bin/sh
printf '%s\n' "$@" > "$ARGS_PATH"
IFS= read -r request
printf '%s\n' "$request" > "$HELLO_PATH"
printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{"apiVersion":2,"daemonVersion":"remote","pid":42}}'
IFS= read -r request
printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{}}'
cat >/dev/null
`)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	c, err := DialTarget(ctx, Target{SSH: &SSHTarget{Context: "prod", Destination: "box", Command: "devt-tunnel", SSHPath: script, Env: []string{"ARGS_PATH=" + argsPath, "HELLO_PATH=" + helloPath}, Options: []string{"ServerAliveInterval=15"}}}, api.ClientInfo{Kind: "test", Name: "test"})
	if err != nil {
		t.Fatal(err)
	}
	if c.Hello().DaemonVersion != "remote" {
		t.Fatalf("hello = %+v", c.Hello())
	}
	cancel()
	callCtx, callCancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer callCancel()
	var result api.Empty
	if err := c.Call(callCtx, api.EventsSubscribe, api.Empty{}, &result); err != nil {
		t.Fatalf("call after dial context cancellation: %v", err)
	}
	_ = c.Close()
	data, err := os.ReadFile(argsPath)
	if err != nil {
		t.Fatal(err)
	}
	args := strings.Fields(string(data))
	want := []string{"-T", "-o", "ServerAliveInterval=15", "--", "box", "devt-tunnel", "daemon", "dial-stdio"}
	if !reflect.DeepEqual(args, want) {
		t.Fatalf("argv = %#v", args)
	}
	helloData, err := os.ReadFile(helloPath)
	if err != nil {
		t.Fatal(err)
	}
	var request api.Request
	if err := json.Unmarshal(helloData, &request); err != nil {
		t.Fatal(err)
	}
	var hello api.HelloParams
	if err := json.Unmarshal(request.Params, &hello); err != nil {
		t.Fatal(err)
	}
	if hello.Client.Origin == nil || hello.Client.Origin.Transport != "ssh" || hello.Client.Origin.Context != "prod" || hello.Client.Origin.Host == "" {
		t.Fatalf("origin = %+v", hello.Client.Origin)
	}
}

func TestDialTargetRemoteExit(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell helper")
	}
	for _, code := range []int{127, 255} {
		t.Run(strconv.Itoa(code), func(t *testing.T) {
			dir := t.TempDir()
			script := writeExecutable(t, dir, "ssh", "#!/bin/sh\necho first >&2\necho 'last error' >&2\nexit "+strconv.Itoa(code)+"\n")
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			_, err := DialTarget(ctx, Target{SSH: &SSHTarget{Context: "prod", Destination: "box", SSHPath: script}}, api.ClientInfo{Kind: "test", Name: "test"})
			var remote *RemoteError
			if !errors.As(err, &remote) || remote.ExitCode != code || remote.Stderr != "last error" {
				t.Fatalf("err = %#v", err)
			}
			if !TransportError(err) {
				t.Fatalf("remote exit should be a transport error: %v", err)
			}
		})
	}
}

func writeExecutable(t *testing.T, dir, name, body string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(body), 0o700); err != nil {
		t.Fatal(err)
	}
	return path
}
