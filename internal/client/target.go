package client

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/platform"
)

// Target selects either the local control socket or a daemon reached over SSH.
type Target struct {
	Socket string
	SSH    *SSHTarget
}

type SSHTarget struct {
	Context     string
	Destination string
	Command     string
	SSHPath     string
	Env         []string
	Options     []string
	NoStart     bool
	Stderr      io.Writer
}

// RemoteError describes a failure to start or use the SSH transport.
type RemoteError struct {
	Context     string
	Destination string
	ExitCode    int
	Stderr      string
	Err         error
}

func (e *RemoteError) Error() string {
	where := e.Destination
	if e.Context != "" {
		where = e.Context + " (" + e.Destination + ")"
	}
	if e.Stderr != "" {
		return fmt.Sprintf("remote context %s: %s", where, e.Stderr)
	}
	return fmt.Sprintf("remote context %s: %v", where, e.Err)
}

func (e *RemoteError) Unwrap() error { return e.Err }

// DialTarget connects to a local socket or starts an SSH stdio transport.
func DialTarget(ctx context.Context, target Target, info api.ClientInfo) (*Client, error) {
	if target.SSH == nil {
		socket := target.Socket
		if socket == "" {
			var err error
			socket, err = platform.ControlSocket()
			if err != nil {
				return nil, err
			}
		}
		return Dial(ctx, socket, info)
	}
	t := *target.SSH
	if info.Origin == nil {
		host, _ := os.Hostname()
		info.Origin = &api.ClientOrigin{Transport: "ssh", Context: t.Context, Host: host}
	}
	if t.Command == "" {
		t.Command = "devt-tunnel"
	}
	path := t.SSHPath
	if path == "" {
		var err error
		path, err = exec.LookPath("ssh")
		if err != nil {
			return nil, remoteError(t, -1, "", err)
		}
	}
	var conn *sshConn
	helloDone := make(chan struct{})
	c, err := dialManagementWith(ctx, info, func(context.Context) (net.Conn, error) {
		collector := &lastLineWriter{tee: t.Stderr}
		cmd := exec.Command(path, sshArgs(t)...)
		cmd.Env = append(os.Environ(), t.Env...)
		cmd.Stderr = collector
		var startErr error
		conn, startErr = newSSHConn(cmd, collector)
		if startErr != nil {
			return nil, remoteError(t, -1, collector.Last(), startErr)
		}
		go func() {
			select {
			case <-ctx.Done():
				select {
				case <-helloDone:
					return
				default:
					_ = conn.Close()
				}
			case <-helloDone:
			}
		}()
		return conn, nil
	})
	close(helloDone)
	if err != nil {
		if conn != nil {
			_ = conn.Close()
			return nil, remoteError(t, conn.ExitCode(), conn.stderr.Last(), err)
		}
		return nil, err
	}
	if c.hello.APIVersion != api.Version {
		c.Close()
		return nil, api.VersionError(c.hello.APIVersion)
	}
	return c, nil
}

func sshArgs(t SSHTarget) []string {
	args := []string{"-T"}
	for _, option := range t.Options {
		args = append(args, "-o", option)
	}
	args = append(args, "--", t.Destination, t.Command, "daemon", "dial-stdio")
	if t.NoStart {
		args = append(args, "--no-daemon-start")
	}
	return args
}

func remoteError(t SSHTarget, exitCode int, stderr string, err error) *RemoteError {
	return &RemoteError{Context: t.Context, Destination: t.Destination, ExitCode: exitCode, Stderr: stderr, Err: err}
}

type lastLineWriter struct {
	mu   sync.Mutex
	tee  io.Writer
	line string
}

func (w *lastLineWriter) Write(p []byte) (int, error) {
	if w.tee != nil {
		_, _ = w.tee.Write(p)
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	s := bufio.NewScanner(strings.NewReader(string(p)))
	for s.Scan() {
		if line := strings.TrimSpace(s.Text()); line != "" {
			w.line = line
		}
	}
	return len(p), nil
}

func (w *lastLineWriter) Last() string { w.mu.Lock(); defer w.mu.Unlock(); return w.line }

type sshConn struct {
	stdin  io.WriteCloser
	stdout io.ReadCloser
	cmd    *exec.Cmd
	stderr *lastLineWriter

	closeOnce sync.Once
	waitDone  chan struct{}
	waitErr   error
	deadline  time.Time
	mu        sync.Mutex
}

func newSSHConn(cmd *exec.Cmd, stderr *lastLineWriter) (*sshConn, error) {
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		stdin.Close()
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		stdin.Close()
		stdout.Close()
		return nil, err
	}
	c := &sshConn{stdin: stdin, stdout: stdout, cmd: cmd, stderr: stderr, waitDone: make(chan struct{})}
	go func() {
		c.waitErr = cmd.Wait()
		close(c.waitDone)
	}()
	return c, nil
}

func (c *sshConn) Read(p []byte) (int, error) { return c.stdout.Read(p) }

func (c *sshConn) Write(p []byte) (int, error) {
	c.mu.Lock()
	deadline := c.deadline
	c.mu.Unlock()
	if deadline.IsZero() {
		return c.stdin.Write(p)
	}
	remaining := time.Until(deadline)
	if remaining <= 0 {
		_ = c.Close()
		return 0, os.ErrDeadlineExceeded
	}
	timer := time.AfterFunc(remaining, func() { _ = c.Close() })
	n, err := c.stdin.Write(p)
	if !timer.Stop() && err == nil {
		return n, os.ErrDeadlineExceeded
	}
	return n, err
}

func (c *sshConn) Close() error {
	c.closeOnce.Do(func() {
		_ = c.stdin.Close()
		select {
		case <-c.waitDone:
		case <-time.After(25 * time.Millisecond):
			_ = c.stdout.Close()
			if c.cmd.Process != nil {
				_ = c.cmd.Process.Kill()
			}
			<-c.waitDone
		}
		_ = c.stdout.Close()
	})
	return nil
}

func (c *sshConn) LocalAddr() net.Addr             { return stdioAddr("local") }
func (c *sshConn) RemoteAddr() net.Addr            { return stdioAddr("ssh") }
func (c *sshConn) SetDeadline(t time.Time) error   { return c.SetWriteDeadline(t) }
func (c *sshConn) SetReadDeadline(time.Time) error { return nil }
func (c *sshConn) SetWriteDeadline(t time.Time) error {
	c.mu.Lock()
	c.deadline = t
	c.mu.Unlock()
	return nil
}
func (c *sshConn) ExitCode() int {
	select {
	case <-c.waitDone:
		if c.waitErr == nil {
			return 0
		}
		var exit *exec.ExitError
		if errors.As(c.waitErr, &exit) {
			return exit.ExitCode()
		}
	default:
	}
	return -1
}

type stdioAddr string

func (a stdioAddr) Network() string { return "stdio" }
func (a stdioAddr) String() string  { return string(a) }
