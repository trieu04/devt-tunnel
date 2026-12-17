package host

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/trieu04/devt-tunnel/internal/askpass"
	"github.com/trieu04/devt-tunnel/internal/client"
	corecontexts "github.com/trieu04/devt-tunnel/internal/core/contexts"
	"github.com/trieu04/devt-tunnel/internal/core/secret"
)

func TestServiceRoutesActiveAndLocalOnlyCalls(t *testing.T) {
	local := newFakeDaemon("local.toml")
	remote := newFakeDaemon("remote.toml")
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	store := contextStoreFixture(t, "prod", "stage", "other", "fourth")
	s.configureContexts(store, filepath.Join(t.TempDir(), "app-state.json"))
	s.remoteConnect = func(_ context.Context, item corecontexts.Context) (daemonClient, error) {
		if item.Name == "prod" {
			return remote, nil
		}
		return newFakeDaemon(item.Name + ".toml"), nil
	}
	t.Cleanup(s.Shutdown)

	if err := s.SwitchContext("prod"); err != nil {
		t.Fatal(err)
	}
	eventually(t, 30*time.Second, func() bool { return s.Contexts().State == stateConnected })
	if err := s.Start("db"); err != nil {
		t.Fatal(err)
	}
	if len(remote.recorded("tunnel.start")) != 1 || len(local.recorded("tunnel.start")) != 0 {
		t.Fatalf("start calls local=%d remote=%d", len(local.recorded("tunnel.start")), len(remote.recorded("tunnel.start")))
	}
	if _, err := s.ListApprovals(); err != nil {
		t.Fatal(err)
	}
	if hosts := s.LocalSSHHosts(); hosts.ConfigPath != "local.toml" {
		t.Fatalf("local SSH hosts = %+v", hosts)
	}
	if len(local.recorded("approval.list")) != 1 || len(remote.recorded("approval.list")) != 0 {
		t.Fatal("local-only approval call reached remote")
	}
	if len(local.recorded("ssh.hosts")) != 1 || len(remote.recorded("ssh.hosts")) != 0 {
		t.Fatal("local SSH hosts call reached remote")
	}
}

func TestSwitchContextReturnsWhileConnecting(t *testing.T) {
	local := newFakeDaemon("local.toml")
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	s.configureContexts(contextStoreFixture(t, "prod"), filepath.Join(t.TempDir(), "app-state.json"))
	started := make(chan struct{})
	release := make(chan struct{})
	s.remoteConnect = func(ctx context.Context, _ corecontexts.Context) (daemonClient, error) {
		close(started)
		select {
		case <-release:
			return newFakeDaemon("remote.toml"), nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	t.Cleanup(func() {
		select {
		case <-release:
		default:
			close(release)
		}
		s.Shutdown()
	})

	if err := s.SwitchContext("prod"); err != nil {
		t.Fatal(err)
	}
	if view := s.Contexts(); view.Active != "prod" || view.State != stateConnecting {
		t.Fatalf("contexts immediately after switch = %+v", view)
	}
	select {
	case <-started:
	case <-time.After(30 * time.Second):
		t.Fatal("maintain loop did not make the first attempt")
	}
	close(release)
	eventually(t, 30*time.Second, func() bool { return s.Contexts().State == stateConnected })
}

func TestSaveActiveContextReconnectsRenamedContext(t *testing.T) {
	local := newFakeDaemon("local.toml")
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	store := contextStoreFixture(t, "prod")
	s.configureContexts(store, filepath.Join(t.TempDir(), "app-state.json"))
	s.remoteConnect = func(_ context.Context, item corecontexts.Context) (daemonClient, error) {
		return newFakeDaemon(item.Name + ".toml"), nil
	}
	t.Cleanup(s.Shutdown)

	if err := s.SwitchContext("prod"); err != nil {
		t.Fatal(err)
	}
	eventually(t, 30*time.Second, func() bool { return s.Contexts().State == stateConnected })
	if err := s.SaveContext(corecontexts.Context{Name: "production", SSH: "prod-box"}, "prod"); err != nil {
		t.Fatal(err)
	}
	if view := s.Contexts(); view.Active != "production" {
		t.Fatalf("active context after rename = %+v", view)
	}
}

func TestServiceRecentContextsAndDeleteActive(t *testing.T) {
	local := newFakeDaemon("local.toml")
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	store := contextStoreFixture(t, "prod", "stage", "other", "fourth")
	s.configureContexts(store, filepath.Join(t.TempDir(), "app-state.json"))
	s.remoteConnect = func(_ context.Context, item corecontexts.Context) (daemonClient, error) {
		return newFakeDaemon(item.Name + ".toml"), nil
	}
	t.Cleanup(s.Shutdown)

	for _, name := range []string{"prod", "stage", "other", "fourth"} {
		if err := s.SwitchContext(name); err != nil {
			t.Fatal(err)
		}
	}
	if got, want := s.Contexts().Recent, []string{"fourth", "other", "stage"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("recent = %v, want %v", got, want)
	}
	if err := s.DeleteContext("fourth"); err != nil {
		t.Fatal(err)
	}
	view := s.Contexts()
	if view.Active != corecontexts.Local || contains(view.Recent, "fourth") {
		t.Fatalf("contexts after delete = %+v", view)
	}
}

func TestShutdownDoesNotStopRemoteDaemon(t *testing.T) {
	local := newFakeDaemon("local.toml")
	remote := newFakeDaemon("remote.toml")
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	s.configureContexts(contextStoreFixture(t, "prod"), filepath.Join(t.TempDir(), "app-state.json"))
	s.remoteConnect = func(context.Context, corecontexts.Context) (daemonClient, error) { return remote, nil }
	if err := s.SwitchContext("prod"); err != nil {
		t.Fatal(err)
	}
	s.Shutdown()
	if len(remote.recorded("daemon.shutdown")) != 0 || len(local.recorded("daemon.shutdown")) != 1 {
		t.Fatalf("shutdown calls local=%d remote=%d", len(local.recorded("daemon.shutdown")), len(remote.recorded("daemon.shutdown")))
	}
}

func TestRemoteCommandNotFoundState(t *testing.T) {
	remote := &conn{state: stateConnecting}
	remote.setError(&client.RemoteError{Context: "prod", Destination: "prod-box", ExitCode: 127, Stderr: "not found"}, false)
	if remote.state != stateUnreachable || !remote.commandNotFound || remote.lastStderr != "not found" {
		t.Fatalf("remote state = %+v", remote)
	}
}

func TestControlPromptAnswerAndCancel(t *testing.T) {
	local := newFakeDaemon("local.toml")
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	t.Cleanup(s.Shutdown)
	remote := &conn{name: "prod", state: stateConnecting}
	s.mu.Lock()
	s.activeRemote = remote
	s.mu.Unlock()

	result := make(chan error, 1)
	go func() {
		answer, err := s.askControl(context.Background(), askpass.Prompt{TunnelID: "ctx:prod", Text: "Password:", Kind: askpass.KindPassword})
		if err == nil && answer != "secret" {
			err = errors.New("wrong answer")
		}
		result <- err
	}()
	var id string
	deadline := time.Now().Add(30 * time.Second)
	for id == "" && time.Now().Before(deadline) {
		s.mu.Lock()
		for pending := range s.controlPrompts {
			id = pending
		}
		s.mu.Unlock()
		time.Sleep(time.Millisecond)
	}
	if id == "" {
		t.Fatal("control prompt was not registered")
	}
	s.AnswerPrompt(id, "secret", false)
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	remote.mu.Lock()
	state := remote.state
	remote.mu.Unlock()
	if state != stateConnecting {
		t.Fatalf("state = %s", state)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := s.askControl(ctx, askpass.Prompt{TunnelID: "ctx:prod", Text: "OTP:", Kind: askpass.KindOther}); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel error = %v", err)
	}
}

func contextStoreFixture(t *testing.T, names ...string) *corecontexts.Store {
	t.Helper()
	store := corecontexts.NewStore(filepath.Join(t.TempDir(), "contexts.toml"))
	if _, err := store.Update(func(file *corecontexts.File) error {
		for _, name := range names {
			file.Contexts = append(file.Contexts, corecontexts.Context{Name: name, SSH: name + "-box"})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return store
}

func contains(values []string, value string) bool {
	for _, item := range values {
		if item == value {
			return true
		}
	}
	return false
}
