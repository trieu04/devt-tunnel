// Package contexts loads and saves the client-side remote context list.
package contexts

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"github.com/BurntSushi/toml"
)

const (
	Local          = "local"
	DefaultCommand = "devt-tunnel"
)

var (
	ErrConflict = errors.New("contexts.toml changed on disk")
	nameRE      = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,62}$`)
	sshRE       = regexp.MustCompile(`^[A-Za-z0-9._@:-]+$`)
	commandRE   = regexp.MustCompile(`^[A-Za-z0-9._/-]+$`)
)

type Context struct {
	Name        string `toml:"name" json:"name"`
	Description string `toml:"description" json:"description"`
	SSH         string `toml:"ssh" json:"ssh"`
	Command     string `toml:"command" json:"command"`
}

type File struct {
	Contexts []Context `toml:"context" json:"contexts"`
}

func (f File) Find(name string) (Context, bool) {
	for _, c := range f.Contexts {
		if c.Name == name {
			return c, true
		}
	}
	return Context{}, false
}

func Validate(c Context) error {
	if !nameRE.MatchString(c.Name) || c.Name == Local {
		return fmt.Errorf("invalid context name %q", c.Name)
	}
	if err := validateSSH(c.SSH); err != nil {
		return fmt.Errorf("context %q: %w", c.Name, err)
	}
	if err := validateCommand(c.Command); err != nil {
		return fmt.Errorf("context %q: %w", c.Name, err)
	}
	return nil
}

func ValidateFile(f File) error {
	seen := make(map[string]bool, len(f.Contexts))
	for _, c := range f.Contexts {
		if err := Validate(c); err != nil {
			return err
		}
		if seen[c.Name] {
			return fmt.Errorf("duplicate context name %q", c.Name)
		}
		seen[c.Name] = true
	}
	return nil
}

func validateSSH(value string) error {
	if value == "" || strings.HasPrefix(value, "-") {
		return fmt.Errorf("invalid ssh destination %q", value)
	}
	if strings.HasPrefix(value, "ssh://") {
		return validateSSHURL(value)
	}
	if strings.Contains(value, "[") || strings.Contains(value, "]") {
		return validateBracketedSSH(value)
	}
	if !sshRE.MatchString(value) {
		return fmt.Errorf("invalid ssh destination %q", value)
	}
	return nil
}

func validateSSHURL(value string) error {
	u, err := url.Parse(value)
	if err != nil || u.Scheme != "ssh" || u.Opaque != "" || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return fmt.Errorf("invalid ssh destination %q", value)
	}
	if u.User != nil {
		if _, set := u.User.Password(); set || u.User.Username() == "" || !sshRE.MatchString(u.User.Username()) {
			return fmt.Errorf("invalid ssh destination %q", value)
		}
	}
	if !validHost(u.Hostname()) {
		return fmt.Errorf("invalid ssh destination %q", value)
	}
	if err := validPort(u.Port()); err != nil {
		return fmt.Errorf("invalid ssh destination %q: %w", value, err)
	}
	return nil
}

func validateBracketedSSH(value string) error {
	hostpart := value
	if at := strings.LastIndex(value, "@"); at >= 0 {
		user := value[:at]
		if user == "" || !sshRE.MatchString(user) {
			return fmt.Errorf("invalid ssh destination %q", value)
		}
		hostpart = value[at+1:]
	}
	if strings.HasPrefix(hostpart, "[") && strings.HasSuffix(hostpart, "]") {
		return validIPLiteral(hostpart[1:len(hostpart)-1], value)
	}
	host, port, err := net.SplitHostPort(hostpart)
	if err != nil || !strings.HasPrefix(hostpart, "[") || net.ParseIP(host) == nil {
		return fmt.Errorf("invalid ssh destination %q", value)
	}
	if err := validPort(port); err != nil {
		return fmt.Errorf("invalid ssh destination %q: %w", value, err)
	}
	return nil
}

func validIPLiteral(host, value string) error {
	if net.ParseIP(host) == nil {
		return fmt.Errorf("invalid ssh destination %q", value)
	}
	return nil
}

func validHost(host string) bool {
	if host == "" {
		return false
	}
	if net.ParseIP(host) != nil {
		return true
	}
	return regexp.MustCompile(`^[A-Za-z0-9._-]+$`).MatchString(host)
}

func validPort(port string) error {
	if port == "" {
		return nil
	}
	n, err := strconv.Atoi(port)
	if err != nil || n < 1 || n > 65535 {
		return fmt.Errorf("port must be between 1 and 65535")
	}
	return nil
}

func validateCommand(command string) error {
	if command == "" {
		return nil
	}
	if strings.HasPrefix(command, "-") || !commandRE.MatchString(command) {
		return fmt.Errorf("invalid remote command %q", command)
	}
	// The command runs on the remote (Unix) host, so judge it by POSIX rules
	// whatever OS this client runs on.
	if strings.Contains(command, "/") && !path.IsAbs(command) {
		return fmt.Errorf("remote command %q must be an absolute path or bare name", command)
	}
	return nil
}

// Store serializes updates and detects changes made by another process.
type Store struct {
	path   string
	mu     sync.Mutex
	seen   [sha256.Size]byte
	loaded bool
}

func NewStore(path string) *Store { return &Store{path: path} }

func (s *Store) Load() (File, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, data, err := s.read()
	if err != nil {
		return File{}, err
	}
	s.remember(data)
	return f, nil
}

func (s *Store) Update(fn func(*File) error) (File, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		data = nil
	} else if err != nil {
		return File{}, err
	}
	if s.loaded && sha256.Sum256(data) != s.seen {
		return File{}, ErrConflict
	}
	f, err := decode(s.path, data)
	if err != nil {
		return File{}, err
	}
	if err := fn(&f); err != nil {
		return File{}, err
	}
	if err := ValidateFile(f); err != nil {
		return File{}, err
	}
	newData, err := encode(f)
	if err != nil {
		return File{}, err
	}
	if err := atomicWrite(s.path, newData); err != nil {
		return File{}, err
	}
	s.remember(newData)
	return f, nil
}

func (s *Store) read() (File, []byte, error) {
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return File{}, nil, nil
	}
	if err != nil {
		return File{}, nil, err
	}
	f, err := decode(s.path, data)
	return f, data, err
}

func (s *Store) remember(data []byte) { s.seen = sha256.Sum256(data); s.loaded = true }

func decode(path string, data []byte) (File, error) {
	var f File
	if len(data) == 0 {
		return f, nil
	}
	meta, err := toml.Decode(string(data), &f)
	if err != nil {
		return File{}, fmt.Errorf("parse %s: %w", path, err)
	}
	if keys := meta.Undecoded(); len(keys) != 0 {
		return File{}, fmt.Errorf("parse %s: unknown key %q", path, keys[0])
	}
	if err := ValidateFile(f); err != nil {
		return File{}, fmt.Errorf("%s: %w", path, err)
	}
	return f, nil
}

func encode(f File) ([]byte, error) {
	var b bytes.Buffer
	b.WriteString("# Written by devt-tunnel. Hand edits are kept; comments are not.\n")
	if err := toml.NewEncoder(&b).Encode(f); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

func atomicWrite(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".contexts-*.toml")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
