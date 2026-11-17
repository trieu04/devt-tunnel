package host

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/client"
	corecontexts "github.com/trieu04/devt-tunnel/internal/core/contexts"
	"github.com/trieu04/devt-tunnel/internal/platform"
)

const eventContext = "context:changed"

type ConnectionState string

const (
	stateConnecting   ConnectionState = "connecting"
	stateConnected    ConnectionState = "connected"
	statePrompting    ConnectionState = "prompting"
	stateReconnecting ConnectionState = "reconnecting"
	stateUnreachable  ConnectionState = "unreachable"
	stateIncompatible ConnectionState = "incompatible"
)

type ContextView struct {
	corecontexts.Context
	State           ConnectionState `json:"state"`
	LastStderr      string          `json:"lastStderr,omitempty"`
	CommandNotFound bool            `json:"commandNotFound,omitempty"`
	APIVersion      int             `json:"apiVersion,omitempty"`
	DaemonVersion   string          `json:"daemonVersion,omitempty"`
}

type ContextsView struct {
	Contexts []ContextView   `json:"contexts"`
	Active   string          `json:"active"`
	Recent   []string        `json:"recent"`
	State    ConnectionState `json:"state"`
}

type ContextTest struct {
	DaemonVersion string `json:"daemonVersion"`
	APIVersion    int    `json:"apiVersion"`
}

type conn struct {
	name      string
	context   corecontexts.Context
	connector connector

	mu              sync.Mutex
	client          daemonClient
	generation      uint64
	err             error
	overview        api.Overview
	settings        api.SettingsResult
	state           ConnectionState
	lastStderr      string
	commandNotFound bool
	cancel          context.CancelFunc
	wg              sync.WaitGroup
}

func (s *Service) configureContexts(store *corecontexts.Store, recentPath string) {
	s.mu.Lock()
	s.contextStore = store
	s.recentPath = recentPath
	s.mu.Unlock()
	s.loadRecent()
}

func (s *Service) defaultRemoteConnector(ctx context.Context, c corecontexts.Context) (daemonClient, error) {
	command := c.Command
	if command == "" {
		command = corecontexts.DefaultCommand
	}
	sshPath := ""
	if tools, err := callLocalContext[[]api.ToolInfo](ctx, s, "tool.list", api.Empty{}); err == nil {
		for _, tool := range tools {
			if tool.Name == "ssh" && tool.Path != "" {
				sshPath = tool.Path
				break
			}
		}
	}
	if sshPath == "" {
		sshPath, _ = (&platform.Tools{}).Resolve("ssh")
	}
	var env []string
	release := func() {}
	s.mu.Lock()
	broker := s.broker
	s.mu.Unlock()
	if broker != nil {
		env, release = broker.Register("ctx:"+c.Name, "")
	}
	connected, err := client.DialTarget(ctx, client.Target{SSH: &client.SSHTarget{
		Context: c.Name, Destination: c.SSH, Command: command, SSHPath: sshPath, Env: env,
		Options: []string{"ServerAliveInterval=15", "ServerAliveCountMax=3"},
	}}, api.ClientInfo{Kind: "gui", Name: "devt-tunnel", Version: Version})
	if err != nil {
		release()
		return nil, err
	}
	wrapped := &releaseClient{daemonClient: connected, release: release}
	go func() { <-connected.Done(); wrapped.doRelease() }()
	return wrapped, nil
}

func (s *Service) Contexts() ContextsView {
	s.mu.Lock()
	store, active, recent := s.contextStore, s.activeRemote, slices.Clone(s.recent)
	s.mu.Unlock()
	view := ContextsView{Active: corecontexts.Local, Recent: recent, State: stateConnected}
	view.Contexts = append(view.Contexts, ContextView{Context: corecontexts.Context{Name: corecontexts.Local, Description: "This machine"}, State: stateConnected})
	if store == nil {
		return view
	}
	file, err := store.Load()
	if err != nil {
		return view
	}
	for _, item := range file.Contexts {
		row := ContextView{Context: item}
		if active != nil && active.name == item.Name {
			active.mu.Lock()
			row.State, row.LastStderr, row.CommandNotFound = active.state, active.lastStderr, active.commandNotFound
			if active.client != nil {
				hello := active.client.Hello()
				row.APIVersion, row.DaemonVersion = hello.APIVersion, hello.DaemonVersion
			}
			active.mu.Unlock()
			view.Active, view.State = item.Name, row.State
		}
		view.Contexts = append(view.Contexts, row)
	}
	return view
}

func (s *Service) SwitchContext(name string) error {
	if name == "" {
		name = corecontexts.Local
	}
	s.mu.Lock()
	old := s.activeRemote
	store := s.contextStore
	s.mu.Unlock()
	if old != nil && old.name == name {
		s.cancelControlPrompts(old.name)
		old.stop()
		old = nil
	}
	if old != nil {
		s.cancelControlPrompts(old.name)
		old.stop()
	}
	if name == corecontexts.Local {
		s.mu.Lock()
		s.activeRemote = nil
		s.mu.Unlock()
		s.contextChanged(corecontexts.Local)
		return nil
	}
	if store == nil {
		return errors.New("contexts store is unavailable")
	}
	file, err := store.Load()
	if err != nil {
		return err
	}
	item, ok := file.Find(name)
	if !ok {
		return fmt.Errorf("unknown context %q", name)
	}
	remote := &conn{name: name, context: item, state: stateConnecting}
	remote.connector = func(ctx context.Context) (daemonClient, error) { return s.remoteConnect(ctx, item) }
	ctx, cancel := context.WithCancel(s.ctx)
	remote.cancel = cancel
	s.mu.Lock()
	s.activeRemote = remote
	s.addRecentLocked(name)
	s.mu.Unlock()
	s.saveRecent()
	s.contextChanged(name)
	remote.wg.Add(1)
	go s.maintainRemote(ctx, remote)
	return nil
}

func (s *Service) connectRemote(ctx context.Context, remote *conn) (daemonClient, error) {
	c, err := remote.connector(ctx)
	if err != nil {
		return nil, err
	}
	c.Events(func(event api.Event) { s.handleRemoteEvent(remote, c, event) })
	if err = c.Call(ctx, api.EventsSubscribe, api.Empty{}, &api.Empty{}); err != nil {
		c.Close()
		return nil, err
	}
	var overview api.Overview
	if err = c.Call(ctx, "config.overview", api.Empty{}, &overview); err != nil {
		c.Close()
		return nil, err
	}
	var settings api.SettingsResult
	if err = c.Call(ctx, "settings.get", api.Empty{}, &settings); err != nil {
		c.Close()
		return nil, err
	}
	remote.mu.Lock()
	remote.client, remote.overview, remote.settings = c, overview, settings
	remote.generation++
	remote.err, remote.lastStderr, remote.commandNotFound, remote.state = nil, "", false, stateConnected
	remote.mu.Unlock()
	s.contextChanged(remote.name)
	return c, nil
}

func (s *Service) maintainRemote(ctx context.Context, remote *conn) {
	defer remote.wg.Done()
	backoff := 250 * time.Millisecond
	firstAttempt := true
	var current daemonClient
	for {
		if current != nil {
			select {
			case <-ctx.Done():
				return
			case <-current.Done():
				remote.mu.Lock()
				if remote.client == current {
					remote.client, remote.err, remote.state = nil, io.EOF, stateReconnecting
				}
				remote.mu.Unlock()
				s.contextChanged(remote.name)
				current = nil
			}
			continue
		}
		if !firstAttempt {
			timer := time.NewTimer(backoff)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
		}
		attempt, cancel := context.WithTimeout(ctx, remoteConnectTimeout)
		connected, err := s.connectRemote(attempt, remote)
		cancel()
		if err != nil {
			remote.setError(err, !firstAttempt)
			s.contextChanged(remote.name)
			firstAttempt = false
			backoff = min(backoff*2, 5*time.Second)
			continue
		}
		current, firstAttempt, backoff = connected, false, 250*time.Millisecond
	}
}

func (c *conn) setError(err error, reconnect bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.err = err
	c.state = stateUnreachable
	c.lastStderr = err.Error()
	c.commandNotFound = false
	if reconnect {
		c.state = stateReconnecting
	}
	var remote *client.RemoteError
	if errors.As(err, &remote) {
		if remote.Stderr != "" {
			c.lastStderr = remote.Stderr
		}
		c.commandNotFound = remote.ExitCode == 127
	}
	var rpc *api.Error
	if errors.As(err, &rpc) && rpc.Data.Kind == api.Incompatible {
		c.state = stateIncompatible
	}
}

func (c *conn) stop() {
	if c.cancel != nil {
		c.cancel()
	}
	c.mu.Lock()
	client := c.client
	c.client = nil
	c.mu.Unlock()
	if client != nil {
		_ = client.Close()
	}
	c.wg.Wait()
}

func (s *Service) handleRemoteEvent(remote *conn, c daemonClient, event api.Event) {
	remote.mu.Lock()
	current := remote.client == c
	remote.mu.Unlock()
	s.mu.Lock()
	active := s.activeRemote == remote
	desktop, sink := s.host, s.eventSink
	s.mu.Unlock()
	if !current || !active {
		return
	}
	if sink != nil {
		sink(event)
	}
	if desktop == nil {
		return
	}
	switch event.Type {
	case api.EventTunnelsChanged:
		desktop.app.Event.Emit(eventTunnels)
	case api.EventPromptAdded:
		if event.Prompt != nil {
			prompt := *event.Prompt
			prompt.ID = "ctx:" + remote.name + ":" + prompt.ID
			desktop.app.Event.Emit(eventPrompt, prompt)
			desktop.showMain()
		}
	case api.EventToolDownload:
		if event.Download != nil {
			desktop.app.Event.Emit(eventToolDownload, *event.Download)
		}
	}
}

func (s *Service) contextChanged(name string) {
	s.mu.Lock()
	desktop := s.host
	s.mu.Unlock()
	if desktop != nil {
		title := mainTitle
		if name != corecontexts.Local {
			title += " — " + name
		}
		desktop.main.SetTitle(title)
		desktop.app.Event.Emit(eventContext)
		desktop.app.Event.Emit(eventTunnels)
	}
}

func (s *Service) SaveContext(item corecontexts.Context, previousName string) error {
	if err := corecontexts.Validate(item); err != nil {
		return err
	}
	activeName := s.Contexts().Active
	s.mu.Lock()
	store := s.contextStore
	s.mu.Unlock()
	if store == nil {
		return errors.New("contexts store is unavailable")
	}
	_, err := store.Update(func(file *corecontexts.File) error {
		if previousName == "" {
			if _, exists := file.Find(item.Name); exists {
				return fmt.Errorf("context %q already exists", item.Name)
			}
			file.Contexts = append(file.Contexts, item)
			return nil
		}
		for index := range file.Contexts {
			if file.Contexts[index].Name == previousName {
				file.Contexts[index] = item
				return nil
			}
		}
		return fmt.Errorf("unknown context %q", previousName)
	})
	if err != nil {
		return err
	}
	if previousName != "" && activeName == previousName {
		return s.SwitchContext(item.Name)
	}
	s.contextChanged(s.Contexts().Active)
	return nil
}

func (s *Service) DeleteContext(name string) error {
	if name == corecontexts.Local {
		return errors.New("local context cannot be deleted")
	}
	if s.Contexts().Active == name {
		if err := s.SwitchContext(corecontexts.Local); err != nil {
			return err
		}
	}
	s.mu.Lock()
	store := s.contextStore
	s.mu.Unlock()
	if store == nil {
		return errors.New("contexts store is unavailable")
	}
	_, err := store.Update(func(file *corecontexts.File) error {
		before := len(file.Contexts)
		file.Contexts = slices.DeleteFunc(file.Contexts, func(item corecontexts.Context) bool { return item.Name == name })
		if len(file.Contexts) == before {
			return fmt.Errorf("unknown context %q", name)
		}
		return nil
	})
	if err == nil {
		s.mu.Lock()
		s.recent = slices.DeleteFunc(s.recent, func(item string) bool { return item == name })
		s.mu.Unlock()
		s.saveRecent()
		s.contextChanged(corecontexts.Local)
	}
	return err
}

func (s *Service) TestContext(item corecontexts.Context) (ContextTest, error) {
	if err := corecontexts.Validate(item); err != nil {
		return ContextTest{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), remoteConnectTimeout)
	defer cancel()
	c, err := s.remoteConnect(ctx, item)
	if err != nil {
		return ContextTest{}, err
	}
	defer c.Close()
	hello := c.Hello()
	return ContextTest{DaemonVersion: hello.DaemonVersion, APIVersion: hello.APIVersion}, nil
}

func (s *Service) addRecentLocked(name string) {
	s.recent = slices.DeleteFunc(s.recent, func(item string) bool { return item == name })
	s.recent = append([]string{name}, s.recent...)
	if len(s.recent) > 3 {
		s.recent = s.recent[:3]
	}
}

func (s *Service) loadRecent() {
	s.mu.Lock()
	path, store := s.recentPath, s.contextStore
	s.mu.Unlock()
	if path == "" || store == nil {
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	var state struct {
		Recent []string `json:"recent"`
	}
	if json.Unmarshal(data, &state) != nil {
		return
	}
	file, err := store.Load()
	if err != nil {
		return
	}
	state.Recent = slices.DeleteFunc(state.Recent, func(name string) bool { _, ok := file.Find(name); return !ok })
	if len(state.Recent) > 3 {
		state.Recent = state.Recent[:3]
	}
	s.mu.Lock()
	s.recent = state.Recent
	s.mu.Unlock()
}

func (s *Service) saveRecent() {
	s.mu.Lock()
	path, recent := s.recentPath, slices.Clone(s.recent)
	s.mu.Unlock()
	if path == "" {
		return
	}
	data, _ := json.Marshal(struct {
		Recent []string `json:"recent"`
	}{recent})
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	tmp, err := os.CreateTemp(filepath.Dir(path), ".app-state-*.json")
	if err != nil {
		return
	}
	defer os.Remove(tmp.Name())
	_ = tmp.Chmod(0o600)
	if _, err = tmp.Write(data); err == nil {
		err = tmp.Close()
	}
	if err == nil {
		_ = os.Rename(tmp.Name(), path)
	} else {
		_ = tmp.Close()
	}
}
