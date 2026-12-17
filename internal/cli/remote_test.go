package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/client"
)

var remoteCLIBuild struct {
	sync.Once
	path string
	err  error
}

func builtRemoteCLI(t *testing.T) string {
	t.Helper()
	remoteCLIBuild.Do(func() {
		dir, err := os.MkdirTemp("", "devt-tunnel-cli-remote-bin-")
		if err != nil {
			remoteCLIBuild.err = err
			return
		}
		remoteCLIBuild.path = filepath.Join(dir, "devt-tunnel")
		output, err := exec.Command("go", "build", "-o", remoteCLIBuild.path, "../../cmd/devt-tunnel").CombinedOutput()
		if err != nil {
			remoteCLIBuild.err = errors.New(err.Error() + ": " + string(output))
		}
	})
	if remoteCLIBuild.err != nil {
		t.Fatal(remoteCLIBuild.err)
	}
	return remoteCLIBuild.path
}

func setupRemoteCLI(t *testing.T, fixture rpcFixture, argsPath string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("fake ssh is a POSIX shell script")
	}
	fakeDaemon(t, func(method string, params json.RawMessage) (any, *api.Error) {
		if method == api.DaemonStatusMethod {
			return api.DaemonStatus{HelloResult: api.HelloResult{APIVersion: api.Version, DaemonVersion: "dev", PID: os.Getpid()}, Active: true}, nil
		}
		return fixture(method, params)
	})
	bin := t.TempDir()
	script := `#!/bin/sh
if [ -n "$SSH_ARGS_PATH" ]; then
  printf '%s\n' "$@" > "$SSH_ARGS_PATH"
fi
while [ "$#" -gt 0 ]; do
  case "$1" in
    -T) shift ;;
    -o) shift 2 ;;
    --) shift; break ;;
    *) exit 64 ;;
  esac
done
shift
exec "$@"
`
	if err := os.WriteFile(filepath.Join(bin, "ssh"), []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	if argsPath != "" {
		t.Setenv("SSH_ARGS_PATH", argsPath)
	}
	configDir := t.TempDir()
	t.Setenv("DEVT_TUNNEL_CONFIG_DIR", configDir)
	contents := "[[context]]\nname = \"prod\"\nssh = \"prod-box\"\ncommand = " + quotedTOML(builtRemoteCLI(t)) + "\n"
	if err := os.WriteFile(filepath.Join(configDir, "contexts.toml"), []byte(contents), 0o600); err != nil {
		t.Fatal(err)
	}
}

func quotedTOML(value string) string {
	data, _ := json.Marshal(value)
	return string(data)
}

func TestContextFlagAndUnknownContext(t *testing.T) {
	root := newRoot(newApp(IO{}, Options{}))
	flag := root.PersistentFlags().Lookup("context")
	if flag == nil || flag.Shorthand != "c" {
		t.Fatalf("context flag = %+v", flag)
	}
	t.Setenv("DEVT_TUNNEL_CONFIG_DIR", t.TempDir())
	var diagnostics bytes.Buffer
	code := Run(context.Background(), []string{"-c", "missing", "ls"}, IO{Err: &diagnostics}, Options{})
	if code != 2 || !strings.Contains(diagnostics.String(), "known contexts: local") {
		t.Fatalf("code=%d stderr=%q", code, &diagnostics)
	}
}

func TestContextRejectedCommands(t *testing.T) {
	for _, args := range [][]string{
		{"--context", "prod", "config", "edit"},
		{"--context", "prod", "daemon", "run"},
		{"--context", "prod", "daemon", "dial-stdio"},
		{"--context", "prod", "completion", "bash"},
		{"--context", "prod", "man"},
		{"--context", "prod", "docs"},
		{"--context", "prod", "mcp", "serve"},
		{"--context", "prod", "mcp", "config"},
		{"--context", "prod", "doctor"},
	} {
		var diagnostics bytes.Buffer
		if code := Run(context.Background(), args, IO{Err: &diagnostics}, Options{}); code != 2 || !strings.Contains(diagnostics.String(), "does not accept --context") {
			t.Errorf("%v: code=%d stderr=%q", args, code, &diagnostics)
		}
	}
}

func TestRemoteJSONContextAndBatchMode(t *testing.T) {
	argsPath := filepath.Join(t.TempDir(), "ssh-args")
	setupRemoteCLI(t, func(method string, _ json.RawMessage) (any, *api.Error) {
		if method == "tunnel.list" {
			return fixtureTunnels(), nil
		}
		return nil, api.NewError(api.Internal, "unexpected method "+method)
	}, argsPath)
	var out, diagnostics bytes.Buffer
	code := Run(context.Background(), []string{"--context", "prod", "--no-input", "--json", "ls"}, IO{Out: &out, Err: &diagnostics}, Options{})
	if code != 0 {
		t.Fatalf("code=%d stderr=%s", code, &diagnostics)
	}
	var result struct {
		Context string `json:"context"`
	}
	if err := json.Unmarshal(out.Bytes(), &result); err != nil || result.Context != "prod" {
		t.Fatalf("result=%+v err=%v output=%s", result, err, &out)
	}
	data, err := os.ReadFile(argsPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), "-o\nBatchMode=yes\n") {
		t.Fatalf("ssh args do not enable BatchMode: %q", data)
	}
}

func TestRemoteConnectionOutlivesDialContext(t *testing.T) {
	// The dial context is canceled as soon as the connection is up. Polls that
	// still succeed afterwards prove the connection is not bound to it.
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var polls atomic.Int32
	setupRemoteCLI(t, func(method string, _ json.RawMessage) (any, *api.Error) {
		switch method {
		case "tunnel.list":
			return fixtureTunnels(), nil
		case "logs.since":
			if polls.Add(1) == 3 {
				cancel()
			}
			return api.LogsResult{Lines: nil}, nil
		default:
			return nil, api.NewError(api.Internal, "unexpected method "+method)
		}
	}, "")
	var diagnostics bytes.Buffer
	code := Run(ctx, []string{"--context", "prod", "logs", "db-prod", "--follow"}, IO{Err: &diagnostics}, Options{})
	if code != 0 || polls.Load() < 3 {
		t.Fatalf("code=%d polls=%d stderr=%s", code, polls.Load(), &diagnostics)
	}
}

func TestRemoteExitCodeMapping(t *testing.T) {
	for _, tc := range []struct {
		err  error
		code int
		name string
	}{
		{&client.RemoteError{ExitCode: 127, Err: errors.New("exit")}, 8, "not_found"},
		{&client.RemoteError{ExitCode: 255, Err: errors.New("exit")}, 7, "daemon"},
		{&client.RemoteError{ExitCode: -1, Err: exec.ErrNotFound}, 8, "not_found"},
	} {
		if code, name := errorStatus(tc.err); code != tc.code || name != tc.name {
			t.Errorf("%v: got %d/%s want %d/%s", tc.err, code, name, tc.code, tc.name)
		}
	}
}

func TestRemoteDialTimeout(t *testing.T) {
	if got := remoteDialTimeout(10*time.Second, true); got != 2*time.Minute {
		t.Fatalf("interactive timeout = %s", got)
	}
	if got := remoteDialTimeout(3*time.Minute, true); got != 3*time.Minute {
		t.Fatalf("long interactive timeout = %s", got)
	}
	if got := remoteDialTimeout(10*time.Second, false); got != 10*time.Second {
		t.Fatalf("noninteractive timeout = %s", got)
	}
}

func TestStripControlSequences(t *testing.T) {
	input := "ok\x00\r\x1b[31mred\x1b[0m\x1b]0;title\a!\u009b32mgreen\u009b0m\u0085\t\n"
	want := "okred!green\t\n"
	if got := stripControlSequences(input); got != want {
		t.Fatalf("got %q want %q", got, want)
	}
	if !reflect.DeepEqual([]rune(stripControlSequences("café 世界")), []rune("café 世界")) {
		t.Fatal("stripper changed printable Unicode")
	}
}
