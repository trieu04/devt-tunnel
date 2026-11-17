package host

import (
	"context"
	"path/filepath"
	"reflect"
	"testing"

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
	if err := s.Start("db"); err != nil {
		t.Fatal(err)
	}
	if len(remote.recorded("tunnel.start")) != 1 || len(local.recorded("tunnel.start")) != 0 {
		t.Fatalf("start calls local=%d remote=%d", len(local.recorded("tunnel.start")), len(remote.recorded("tunnel.start")))
	}
	if _, err := s.ListApprovals(); err != nil {
		t.Fatal(err)
	}
	if len(local.recorded("approval.list")) != 1 || len(remote.recorded("approval.list")) != 0 {
		t.Fatal("local-only approval call reached remote")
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
