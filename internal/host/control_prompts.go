package host

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/askpass"
)

type controlAnswer struct {
	value     string
	cancelled bool
}

type controlPrompt struct {
	pending api.PendingPrompt
	context string
	answer  chan controlAnswer
}

type releaseClient struct {
	daemonClient
	release func()
	once    sync.Once
}

func (c *releaseClient) doRelease() { c.once.Do(c.release) }
func (c *releaseClient) Close() error {
	err := c.daemonClient.Close()
	c.doRelease()
	return err
}

func (s *Service) askControl(ctx context.Context, prompt askpass.Prompt) (string, error) {
	name := strings.TrimPrefix(prompt.TunnelID, "ctx:")
	s.mu.Lock()
	s.controlSeq++
	id := fmt.Sprintf("ctl:%d", s.controlSeq)
	pending := api.PendingPrompt{ID: id, Prompt: prompt}
	entry := &controlPrompt{pending: pending, context: name, answer: make(chan controlAnswer, 1)}
	s.controlPrompts[id] = entry
	remote, desktop := s.activeRemote, s.host
	if remote != nil && remote.name == name {
		remote.mu.Lock()
		remote.state = statePrompting
		remote.mu.Unlock()
	}
	s.mu.Unlock()
	if desktop != nil {
		desktop.app.Event.Emit(eventPrompt, pending)
		desktop.app.Event.Emit(eventTunnels)
		desktop.showMain()
	}
	defer func() {
		s.mu.Lock()
		delete(s.controlPrompts, id)
		remote := s.activeRemote
		if remote != nil && remote.name == name {
			remote.mu.Lock()
			if remote.state == statePrompting {
				remote.state = stateConnecting
			}
			remote.mu.Unlock()
		}
		desktop := s.host
		s.mu.Unlock()
		if desktop != nil {
			desktop.app.Event.Emit(eventTunnels)
		}
	}()
	select {
	case answer := <-entry.answer:
		if answer.cancelled {
			return "", errors.New("SSH prompt was cancelled")
		}
		return answer.value, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (s *Service) answerControlPrompt(id, value string, cancelled bool) bool {
	s.mu.Lock()
	entry := s.controlPrompts[id]
	s.mu.Unlock()
	if entry == nil {
		return false
	}
	select {
	case entry.answer <- controlAnswer{value: value, cancelled: cancelled}:
	default:
	}
	return true
}

func (s *Service) cancelControlPrompts(name string) {
	s.mu.Lock()
	var prompts []*controlPrompt
	for _, prompt := range s.controlPrompts {
		if prompt.context == name {
			prompts = append(prompts, prompt)
		}
	}
	s.mu.Unlock()
	for _, prompt := range prompts {
		select {
		case prompt.answer <- controlAnswer{cancelled: true}:
		default:
		}
	}
}

func (s *Service) appendControlPrompts(overview *api.Overview) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, prompt := range s.controlPrompts {
		overview.Prompts = append(overview.Prompts, prompt.pending)
	}
}
