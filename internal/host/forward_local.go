package host

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"

	"github.com/trieu04/devt-tunnel/internal/api"
	corecontexts "github.com/trieu04/devt-tunnel/internal/core/contexts"
	"github.com/trieu04/devt-tunnel/internal/core/model"
	"github.com/trieu04/devt-tunnel/internal/core/supervisor"
)

type LocalForward struct {
	ID       string `json:"id"`
	Listen   string `json:"listen"`
	Existing bool   `json:"existing"`
}

func (s *Service) ForwardToLocal(tunnelID, listen string) (LocalForward, error) {
	s.mu.Lock()
	remote := s.activeRemote
	s.mu.Unlock()
	if remote == nil {
		return LocalForward{}, errors.New("Forward to Local is only available on a remote context")
	}
	port, err := endpointPort(listen)
	if err != nil {
		return LocalForward{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	overview, err := callLocalContext[api.Overview](ctx, s, "config.overview", api.Empty{})
	if err != nil {
		return LocalForward{}, err
	}
	if existing, ok := findLocalForward(overview, remote.context, port); ok {
		existing.Existing = true
		return existing, nil
	}
	request := strconv.Itoa(port)
	if s.portAvailable != nil && !s.portAvailable(net.JoinHostPort("127.0.0.1", request)) {
		request = "auto"
	}
	tunnel, err := buildLocalForward(remote.context, tunnelID, port, request)
	if err != nil {
		return LocalForward{}, err
	}
	result, err := runLocalForward(ctx, s, tunnel)
	var rpc *api.Error
	if err != nil && request != "auto" && errors.As(err, &rpc) && rpc.Data.Kind == api.PortInUse {
		tunnel.Forwards[0].ListenPort = "auto"
		result, err = runLocalForward(ctx, s, tunnel)
	}
	if err != nil {
		return LocalForward{}, err
	}
	view, err := callLocalContext[api.TunnelView](ctx, s, "tunnel.get", api.IDParams{ID: result.ID})
	if err != nil {
		return LocalForward{}, err
	}
	return LocalForward{ID: result.ID, Listen: localForwardListen(view)}, nil
}

func runLocalForward(ctx context.Context, s *Service, tunnel model.Tunnel) (api.RunEphemeralResult, error) {
	return callLocalContext[api.RunEphemeralResult](ctx, s, "tunnel.runEphemeral", api.RunEphemeralParams{Tunnel: tunnel, Detached: true})
}

func buildLocalForward(c corecontexts.Context, tunnelID string, port int, listenPort string) (model.Tunnel, error) {
	ssh, err := sshForContext(c.SSH)
	if err != nil {
		return model.Tunnel{}, err
	}
	ssh.Flags = []string{"-N"}
	ssh.Options = map[string]string{"ServerAliveInterval": "30"}
	return model.Tunnel{
		Name:      fmt.Sprintf("Forward %s/%s to Local", c.Name, tunnelID),
		Type:      model.TypeSSH,
		Reconnect: true,
		SSH:       ssh,
		Forwards: []model.Forward{{
			Kind:       model.ForwardLocal,
			ListenPort: listenPort,
			Target:     net.JoinHostPort("127.0.0.1", strconv.Itoa(port)),
		}},
	}, nil
}

func sshForContext(destination string) (*model.SSH, error) {
	if strings.HasPrefix(destination, "ssh://") {
		u, err := url.Parse(destination)
		if err != nil {
			return nil, err
		}
		port, err := optionalPort(u.Port())
		if err != nil {
			return nil, err
		}
		user := ""
		if u.User != nil {
			user = u.User.Username()
		}
		return &model.SSH{User: user, Hostname: u.Hostname(), Port: port}, nil
	}
	user, hostpart := "", destination
	if at := strings.LastIndex(hostpart, "@"); at >= 0 {
		user, hostpart = hostpart[:at], hostpart[at+1:]
	}
	if strings.HasPrefix(hostpart, "[") && strings.HasSuffix(hostpart, "]") {
		return &model.SSH{User: user, Hostname: strings.TrimSuffix(strings.TrimPrefix(hostpart, "["), "]")}, nil
	}
	if host, portText, err := net.SplitHostPort(hostpart); err == nil {
		port, err := optionalPort(portText)
		if err != nil {
			return nil, err
		}
		return &model.SSH{User: user, Hostname: strings.Trim(host, "[]"), Port: port}, nil
	}
	if user != "" {
		return &model.SSH{User: user, Hostname: hostpart}, nil
	}
	return &model.SSH{Host: destination}, nil
}

func optionalPort(value string) (int, error) {
	if value == "" {
		return 0, nil
	}
	port, err := strconv.Atoi(value)
	if err != nil || port < 1 || port > 65535 {
		return 0, fmt.Errorf("invalid SSH port %q", value)
	}
	return port, nil
}

func endpointPort(value string) (int, error) {
	value = strings.TrimSpace(value)
	if u, err := url.Parse(value); err == nil && u.Scheme != "" && u.Host != "" {
		port := u.Port()
		if port == "" {
			switch u.Scheme {
			case "http":
				port = "80"
			case "https":
				port = "443"
			}
		}
		return requiredPort(port, value)
	}
	_, port, err := net.SplitHostPort(value)
	if err != nil {
		port = value
		if index := strings.LastIndex(value, ":"); index >= 0 {
			port = value[index+1:]
		}
	}
	return requiredPort(port, value)
}

func requiredPort(port, value string) (int, error) {
	n, err := strconv.Atoi(port)
	if err != nil || n < 1 || n > 65535 {
		return 0, fmt.Errorf("cannot forward endpoint %q: no valid port", value)
	}
	return n, nil
}

func findLocalForward(overview api.Overview, c corecontexts.Context, port int) (LocalForward, bool) {
	wantSSH, err := sshForContext(c.SSH)
	if err != nil {
		return LocalForward{}, false
	}
	wantTarget := strconv.Itoa(port)
	for _, view := range overview.Tunnels {
		if view.Tunnel.Type != model.TypeSSH || view.Tunnel.SSH == nil || !sameSSH(view.Tunnel.SSH, wantSSH) || !activeStatus(view.Status.State) {
			continue
		}
		for _, forward := range view.Tunnel.Forwards {
			if forward.Kind != model.ForwardLocal {
				continue
			}
			targetHost, targetPort, err := net.SplitHostPort(forward.Target)
			if err == nil && targetPort == wantTarget && loopbackHost(targetHost) {
				return LocalForward{ID: view.Tunnel.ID, Listen: localForwardListen(view)}, true
			}
		}
	}
	return LocalForward{}, false
}

func loopbackHost(host string) bool {
	host = strings.Trim(host, "[]")
	return host == "localhost" || host == "127.0.0.1" || host == "::1"
}

func sameSSH(a, b *model.SSH) bool {
	return a.Host == b.Host && a.User == b.User && a.Hostname == b.Hostname && a.Port == b.Port
}

func activeStatus(state supervisor.State) bool {
	switch state {
	case supervisor.StateStarting, supervisor.StateRunning, supervisor.StateReconnecting:
		return true
	default:
		return false
	}
}

func localForwardListen(view api.TunnelView) string {
	for _, endpoint := range view.Endpoints {
		if endpoint.Listen != "" && !endpoint.Public {
			return endpoint.Listen
		}
	}
	for _, forward := range view.Tunnel.Forwards {
		if forward.Kind == model.ForwardLocal {
			return forward.Bind
		}
	}
	return ""
}

func (s *Service) LocalActiveCount() int {
	overview, err := callLocal[api.Overview](s, "config.overview", api.Empty{})
	if err != nil {
		return 0
	}
	count := 0
	for _, view := range overview.Tunnels {
		if activeStatus(view.Status.State) {
			count++
		}
	}
	return count
}

func defaultPortAvailable(address string) bool {
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return false
	}
	_ = listener.Close()
	return true
}
