package contexts

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
)

func TestValidate(t *testing.T) {
	validSSH := []string{"host", "user@host", "user@host:2222", "[::1]", "user@[::1]:22", "ssh://u@h:22"}
	for _, ssh := range validSSH {
		t.Run("ssh valid "+ssh, func(t *testing.T) {
			if err := Validate(Context{Name: "prod", SSH: ssh}); err != nil {
				t.Fatal(err)
			}
		})
	}
	invalidSSH := []string{"", "-oProxyCommand=x", "ssh://u:p@h", "ssh://h/path", "ssh://h?x", "ssh://h:0", "ssh://h:70000", "bad host", "h;id", "h$HOME", "h`id`"}
	for _, ssh := range invalidSSH {
		t.Run("ssh invalid "+ssh, func(t *testing.T) {
			if err := Validate(Context{Name: "prod", SSH: ssh}); err == nil {
				t.Fatal("expected error")
			}
		})
	}

	for _, name := range []string{"a", "prod.eu-1", "a_b"} {
		if err := Validate(Context{Name: name, SSH: "host"}); err != nil {
			t.Errorf("name %q: %v", name, err)
		}
	}
	for _, name := range []string{"", "local", "UPPER", "-bad", strings.Repeat("a", 64)} {
		if err := Validate(Context{Name: name, SSH: "host"}); err == nil {
			t.Errorf("name %q accepted", name)
		}
	}

	for _, command := range []string{"", "devt-tunnel", "/opt/devt-tunnel", "/home/u/bin/devt_tunnel-1"} {
		if err := Validate(Context{Name: "prod", SSH: "host", Command: command}); err != nil {
			t.Errorf("command %q: %v", command, err)
		}
	}
	for _, command := range []string{"-bad", "relative/path", "two words", "cmd;id", "cmd$HOME", "cmd`id`"} {
		if err := Validate(Context{Name: "prod", SSH: "host", Command: command}); err == nil {
			t.Errorf("command %q accepted", command)
		}
	}
}

func TestValidateFileRejectsDuplicate(t *testing.T) {
	c := Context{Name: "prod", SSH: "host"}
	if err := ValidateFile(File{Contexts: []Context{c, c}}); err == nil || !strings.Contains(err.Error(), "duplicate") {
		t.Fatalf("got %v", err)
	}
}

func TestStoreRoundTripAndFind(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "contexts.toml")
	s := NewStore(path)
	if got, err := s.Load(); err != nil || len(got.Contexts) != 0 {
		t.Fatalf("missing load: %+v %v", got, err)
	}
	want := Context{Name: "prod", Description: "Production", SSH: "user@host:22", Command: "/opt/devt-tunnel"}
	got, err := s.Update(func(f *File) error {
		f.Contexts = append(f.Contexts, want)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if found, ok := got.Find("prod"); !ok || !reflect.DeepEqual(found, want) {
		t.Fatalf("find = %+v, %v", found, ok)
	}
	// Windows has no POSIX permission bits to check.
	if mode := fileMode(t, path); runtime.GOOS != "windows" && mode.Perm() != 0o600 {
		t.Fatalf("mode = %o", mode.Perm())
	}
	again, err := NewStore(path).Load()
	if err != nil || !reflect.DeepEqual(again, got) {
		t.Fatalf("round trip = %+v, %v", again, err)
	}
}

func TestStoreConflict(t *testing.T) {
	path := filepath.Join(t.TempDir(), "contexts.toml")
	s := NewStore(path)
	if _, err := s.Load(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("# external\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	_, err := s.Update(func(*File) error { return nil })
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("got %v", err)
	}
}

func TestStoreValidatesUpdate(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "contexts.toml"))
	if _, err := s.Update(func(f *File) error {
		f.Contexts = append(f.Contexts, Context{Name: "local", SSH: "host"})
		return nil
	}); err == nil {
		t.Fatal("expected validation error")
	}
}

func fileMode(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode()
}
