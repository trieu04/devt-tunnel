package host

import (
	"context"
	"fmt"
	"reflect"
	"testing"

	"github.com/trieu04/devt-tunnel/internal/api"
	corecontexts "github.com/trieu04/devt-tunnel/internal/core/contexts"
	"github.com/trieu04/devt-tunnel/internal/core/model"
	"github.com/trieu04/devt-tunnel/internal/core/secret"
	"github.com/trieu04/devt-tunnel/internal/core/supervisor"
)

type forwardFake struct {
	*fakeDaemon
	runs []api.RunEphemeralParams
	view api.TunnelView
}

func newForwardFake() *forwardFake { return &forwardFake{fakeDaemon: newFakeDaemon("local.toml")} }

func (f *forwardFake) Call(ctx context.Context, method string, params, result any) error {
	switch method {
	case "tunnel.runEphemeral":
		p := params.(api.RunEphemeralParams)
		recorded := p
		recorded.Tunnel.Forwards = append([]model.Forward(nil), p.Tunnel.Forwards...)
		f.runs = append(f.runs, recorded)
		p.Tunnel.Forwards = append([]model.Forward(nil), p.Tunnel.Forwards...)
		p.Tunnel.ID = fmt.Sprintf("tmp-%d", len(f.runs))
		port := p.Tunnel.Forwards[0].ListenPort
		if port == "auto" {
			port = "25000"
		}
		p.Tunnel.Forwards[0].Bind = "127.0.0.1:" + port
		p.Tunnel.Forwards[0].ListenPort = ""
		f.view = api.TunnelView{
			Tunnel:    p.Tunnel,
			Status:    supervisor.Status{State: supervisor.StateRunning},
			Endpoints: []api.Endpoint{{Kind: "L", Listen: p.Tunnel.Forwards[0].Bind}},
		}
		*(result.(*api.RunEphemeralResult)) = api.RunEphemeralResult{ID: p.Tunnel.ID}
		return nil
	case "tunnel.get":
		*(result.(*api.TunnelView)) = f.view
		return nil
	default:
		return f.fakeDaemon.Call(ctx, method, params, result)
	}
}

func TestForwardToLocalBuildsContextDestination(t *testing.T) {
	tests := []struct {
		name string
		ssh  string
		want model.SSH
	}{
		{"alias", "prod-box", model.SSH{Host: "prod-box"}},
		{"user host port", "deploy@example.com:2222", model.SSH{User: "deploy", Hostname: "example.com", Port: 2222}},
		{"ssh url", "ssh://deploy@example.com:2200", model.SSH{User: "deploy", Hostname: "example.com", Port: 2200}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			local := newForwardFake()
			s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
			s.mu.Lock()
			s.activeRemote = &conn{name: "prod", context: corecontexts.Context{Name: "prod", SSH: tc.ssh}}
			s.mu.Unlock()
			t.Cleanup(s.Shutdown)

			got, err := s.ForwardToLocal("db", "127.0.0.1:5432")
			if err != nil {
				t.Fatal(err)
			}
			if got.ID != "tmp-1" || got.Listen != "127.0.0.1:5432" || got.Existing {
				t.Fatalf("forward = %+v", got)
			}
			if len(local.runs) != 1 || !local.runs[0].Detached {
				t.Fatalf("run calls = %+v", local.runs)
			}
			ssh := *local.runs[0].Tunnel.SSH
			ssh.Flags, ssh.Options = nil, nil
			if !reflect.DeepEqual(ssh, tc.want) {
				t.Fatalf("ssh = %+v, want %+v", ssh, tc.want)
			}
			forward := local.runs[0].Tunnel.Forwards[0]
			if forward.ListenPort != "5432" || forward.Target != "127.0.0.1:5432" {
				t.Fatalf("forward spec = %+v", forward)
			}
		})
	}
}

func TestForwardToLocalUsesAutoWhenPortBusy(t *testing.T) {
	local := newForwardFake()
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	s.portAvailable = func(string) bool { return false }
	s.mu.Lock()
	s.activeRemote = &conn{name: "prod", context: corecontexts.Context{Name: "prod", SSH: "prod-box"}}
	s.mu.Unlock()
	t.Cleanup(s.Shutdown)

	got, err := s.ForwardToLocal("db", "http://127.0.0.1:5432")
	if err != nil {
		t.Fatal(err)
	}
	if local.runs[0].Tunnel.Forwards[0].ListenPort != "auto" || got.Listen != "127.0.0.1:25000" {
		t.Fatalf("run = %+v, result = %+v", local.runs[0], got)
	}
}

func TestLocalActiveCountIgnoresActiveRemote(t *testing.T) {
	local := newForwardFake()
	local.overview.Tunnels = []api.TunnelView{
		{Status: supervisor.Status{State: supervisor.StateRunning}},
		{Status: supervisor.Status{State: supervisor.StateStopped}},
	}
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	s.mu.Lock()
	s.activeRemote = &conn{name: "prod", context: corecontexts.Context{Name: "prod", SSH: "prod-box"}}
	s.mu.Unlock()
	t.Cleanup(s.Shutdown)
	if got := s.LocalActiveCount(); got != 1 {
		t.Fatalf("local active count = %d, want 1", got)
	}
}

func TestForwardToLocalReusesExistingTunnel(t *testing.T) {
	local := newForwardFake()
	local.overview.Tunnels = []api.TunnelView{{
		Tunnel:    model.Tunnel{ID: "tmp-existing", Type: model.TypeSSH, SSH: &model.SSH{Host: "prod-box"}, Forwards: []model.Forward{{Kind: model.ForwardLocal, Bind: "127.0.0.1:15432", Target: "127.0.0.1:5432"}}},
		Status:    supervisor.Status{State: supervisor.StateRunning},
		Endpoints: []api.Endpoint{{Kind: "L", Listen: "127.0.0.1:15432"}},
	}}
	s := newService(func(context.Context) (daemonClient, error) { return local, nil }, fakeAuth{}, &secret.Memory{})
	s.mu.Lock()
	s.activeRemote = &conn{name: "prod", context: corecontexts.Context{Name: "prod", SSH: "prod-box"}}
	s.mu.Unlock()
	t.Cleanup(s.Shutdown)

	got, err := s.ForwardToLocal("db", "5432")
	if err != nil {
		t.Fatal(err)
	}
	if !got.Existing || got.ID != "tmp-existing" || got.Listen != "127.0.0.1:15432" || len(local.runs) != 0 {
		t.Fatalf("forward = %+v, runs = %d", got, len(local.runs))
	}
}
