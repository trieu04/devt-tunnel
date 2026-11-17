package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/trieu04/devt-tunnel/internal/api"
	corecontexts "github.com/trieu04/devt-tunnel/internal/core/contexts"
	"github.com/trieu04/devt-tunnel/internal/platform"
)

func TestContextCommandsWithoutCheck(t *testing.T) {
	t.Setenv("DEVT_TUNNEL_CONFIG_DIR", t.TempDir())
	run := func(args ...string) (int, string, string) {
		var out, diagnostics bytes.Buffer
		code := Run(context.Background(), args, IO{Out: &out, Err: &diagnostics}, Options{})
		return code, out.String(), diagnostics.String()
	}
	if code, _, diagnostics := run("context", "create", "prod", "--ssh", "prod-box", "--description", "Production", "--no-check"); code != 0 {
		t.Fatalf("create: code=%d stderr=%s", code, diagnostics)
	}
	code, out, diagnostics := run("context", "ls", "--json")
	var list struct {
		Contexts []corecontexts.Context `json:"contexts"`
	}
	if err := json.Unmarshal([]byte(out), &list); code != 0 || diagnostics != "" || err != nil || len(list.Contexts) != 2 || list.Contexts[0].Name != "local" || list.Contexts[1].Name != "prod" {
		t.Fatalf("list: code=%d result=%+v err=%v stderr=%s", code, list, err, diagnostics)
	}
	if code, _, diagnostics = run("context", "update", "prod", "--ssh", "new-prod", "--description", ""); code != 0 {
		t.Fatalf("update: code=%d stderr=%s", code, diagnostics)
	}
	path, err := platform.ContextsFile()
	if err != nil {
		t.Fatal(err)
	}
	file, err := corecontexts.NewStore(path).Load()
	if err != nil {
		t.Fatal(err)
	}
	item, ok := file.Find("prod")
	if !ok || item.SSH != "new-prod" || item.Description != "" {
		t.Fatalf("updated context = %+v", item)
	}
	if code, out, diagnostics = run("context", "rm", "prod"); code != 0 || !strings.Contains(out, "keep running") {
		t.Fatalf("rm: code=%d stdout=%s stderr=%s", code, out, diagnostics)
	}
	if code, _, diagnostics = run("context", "rm", "local"); code != 2 || !strings.Contains(diagnostics, "cannot be removed") {
		t.Fatalf("rm local: code=%d stderr=%s", code, diagnostics)
	}
}

func TestContextCreateChecksAndKeepsFailedEntry(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("fake ssh is a POSIX shell script")
	}
	configDir := t.TempDir()
	t.Setenv("DEVT_TUNNEL_CONFIG_DIR", configDir)
	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "ssh"), []byte("#!/bin/sh\necho authentication failed >&2\nexit 255\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	var diagnostics bytes.Buffer
	code := Run(context.Background(), []string{"context", "create", "prod", "--ssh", "prod-box"}, IO{Err: &diagnostics}, Options{})
	if code != 7 || !strings.Contains(diagnostics.String(), "context update prod") {
		t.Fatalf("code=%d stderr=%s", code, &diagnostics)
	}
	path, _ := platform.ContextsFile()
	file, err := corecontexts.NewStore(path).Load()
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := file.Find("prod"); !ok {
		t.Fatal("failed connection check removed the saved context")
	}
}

func TestContextCreateAndShowConnection(t *testing.T) {
	setupRemoteCLI(t, func(method string, _ json.RawMessage) (any, *api.Error) {
		return nil, api.NewError(api.Internal, "unexpected method "+method)
	}, "")
	var out, diagnostics bytes.Buffer
	code := Run(context.Background(), []string{"context", "create", "stage", "--ssh", "stage-box", "--command", builtRemoteCLI(t)}, IO{Out: &out, Err: &diagnostics}, Options{})
	if code != 0 || !strings.Contains(out.String(), "Daemon: test (API 2)") {
		t.Fatalf("create: code=%d stdout=%s stderr=%s", code, &out, &diagnostics)
	}
	out.Reset()
	diagnostics.Reset()
	code = Run(context.Background(), []string{"context", "show", "stage", "--json"}, IO{Out: &out, Err: &diagnostics}, Options{})
	var shown struct {
		Context       corecontexts.Context `json:"context"`
		DaemonVersion string               `json:"daemonVersion"`
	}
	if err := json.Unmarshal(out.Bytes(), &shown); code != 0 || err != nil || shown.Context.Name != "stage" || shown.DaemonVersion != "test" {
		t.Fatalf("show: code=%d result=%+v err=%v stderr=%s output=%s", code, shown, err, &diagnostics, &out)
	}
}
