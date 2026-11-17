package api

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/trieu04/devt-tunnel/internal/core/audit"
	"github.com/trieu04/devt-tunnel/internal/core/model"
	"github.com/trieu04/devt-tunnel/internal/core/secret"
	"github.com/trieu04/devt-tunnel/internal/core/settings"
	"github.com/trieu04/devt-tunnel/internal/core/supervisor"
)

const Version = 2
const MaxMessageSize = 4 * 1024 * 1024

type Request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type Response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *Error          `json:"error,omitempty"`
}

type ErrorKind string

const (
	Conflict           ErrorKind = "conflict"
	NeedsSecret        ErrorKind = "needs_secret"
	NeedsUser          ErrorKind = "needs_user"
	NotFound           ErrorKind = "not_found"
	KeyringUnavailable ErrorKind = "keyring_unavailable"
	Stopped            ErrorKind = "stopped"
	Unknown            ErrorKind = "unknown"
	Internal           ErrorKind = "internal"
	Incompatible       ErrorKind = "incompatible"
	Timeout            ErrorKind = "timeout"
	PolicyDenied       ErrorKind = "policy_denied"
	InvalidSpec        ErrorKind = "invalid_spec"
	PortInUse          ErrorKind = "port_in_use"
	AgentDisabled      ErrorKind = "agent_disabled"
	PendingApproval    ErrorKind = "pending_approval"
	ChecksumMismatch   ErrorKind = "checksum_mismatch" // a download did not match its pinned hash or size
	Network            ErrorKind = "network"           // a download failed in transport
)

type ErrorData struct {
	Kind       ErrorKind `json:"kind"`
	ApprovalID string    `json:"approvalId,omitempty"`
}
type Error struct {
	Code    int       `json:"code"`
	Message string    `json:"message"`
	Data    ErrorData `json:"data"`
}

func (e *Error) Error() string { return e.Message }
func NewError(kind ErrorKind, message string) *Error {
	return &Error{Code: -32000, Message: message, Data: ErrorData{Kind: kind}}
}
func VersionError(found int) *Error {
	return NewError(Incompatible, fmt.Sprintf("daemon API %d is incompatible with client API %d; run devt-tunnel daemon restart (stops all tunnels)", found, Version))
}

type ClientOrigin = model.ClientOrigin

type ClientInfo struct {
	Session string        `json:"session,omitempty"`
	Kind    string        `json:"kind"`
	Name    string        `json:"name"`
	Version string        `json:"version"`
	Origin  *ClientOrigin `json:"origin,omitempty"`
}
type HelloParams struct {
	APIVersion int        `json:"apiVersion"`
	Client     ClientInfo `json:"client"`
}
type HelloResult struct {
	Session       string `json:"session,omitempty"`
	APIVersion    int    `json:"apiVersion"`
	DaemonVersion string `json:"daemonVersion"`
	PID           int    `json:"pid"`
}
type DaemonStatus struct {
	HelloResult
	Active      bool                `json:"active"`
	Connections int                 `json:"connections"`
	Tunnels     []supervisor.Status `json:"tunnels"`
}
type Empty struct{}
type ShutdownParams struct {
	OnlyIfIdle  bool `json:"onlyIfIdle"`
	ExpectedPID int  `json:"expectedPid,omitempty"`
}
type IDParams struct {
	ID string `json:"id"`
}
type TunnelParams struct {
	Tunnel model.Tunnel `json:"tunnel"`
}
type SaveTunnelParams struct {
	Purpose string       `json:"purpose,omitempty"`
	Tunnel  model.Tunnel `json:"tunnel"`
	Start   bool         `json:"start"`
}
type NewDraftParams struct {
	Kind model.TunnelType `json:"kind"`
}
type ImportParams struct {
	Line string `json:"line"`
}
type FavoriteParams struct {
	ID       string `json:"id"`
	Favorite bool   `json:"favorite"`
}
type LogsParams struct {
	ID       string `json:"id"`
	Sequence uint64 `json:"sequence"`
}
type LogsResult struct {
	Sequence uint64               `json:"sequence"`
	Lines    []supervisor.LogLine `json:"lines"`
}
type SaveProfileParams struct {
	Profile model.Profile `json:"profile"`
	Members []string      `json:"members"`
}
type SaveGroupParams struct {
	Group   model.Group `json:"group"`
	Members []string    `json:"members"`
}
type SecretNameParams struct {
	Name string `json:"name"`
}
type SetSecretParams struct {
	Name  string      `json:"name"`
	Value string      `json:"value"`
	Kind  secret.Kind `json:"kind"`
}
type RenameSecretParams struct {
	From string `json:"from"`
	To   string `json:"to"`
}
type AnswerPromptParams struct {
	ID        string `json:"id"`
	Value     string `json:"value"`
	Cancelled bool   `json:"cancelled"`
}
type SSHParams struct {
	Alias     string `json:"alias"`
	ProfileID string `json:"profileId"`
}
type ToolPathParams struct {
	Tool string `json:"tool"`
	Path string `json:"path"`
}
type ToolParams struct {
	Tool string `json:"tool"`
}
type ToolDownloadParams struct {
	Tool string `json:"tool"`
	Use  bool   `json:"use"` // select the downloaded binary when done
}
type ToolVersionParams struct {
	Tool    string `json:"tool"`
	Version string `json:"version"`
}
type ShortcutParams struct {
	Shortcut string `json:"shortcut"`
}
type UpdateChecksParams struct {
	Enabled bool `json:"enabled"`
}
type AgentSettingsParams struct {
	Agent settings.Agent `json:"agent"`
}

type SettingsResult struct {
	Shortcut     string `json:"shortcut"`
	UpdateChecks bool   `json:"updateChecks"`
}
type OrphanParams struct {
	PID int `json:"pid"`
}

const (
	DaemonHello        = "daemon.hello"
	DaemonStatusMethod = "daemon.status"
	DaemonShutdown     = "daemon.shutdown"
	EventsSubscribe    = "events.subscribe"
)

var Methods = []string{
	DaemonHello, DaemonStatusMethod, DaemonShutdown, EventsSubscribe,
	"tunnel.openRequest", "tunnel.waitRequest", "tunnel.checkRequest", "policy.get",
	"approval.list", "approval.get", "approval.decide", "audit.read",
	"tunnel.promote", "tunnel.runEphemeral", "tunnel.open", "tunnel.release",
	"tunnel.list", "tunnel.get", "tunnel.save", "tunnel.delete", "tunnel.start", "tunnel.stop", "tunnel.restart", "tunnel.waitReady", "tunnel.evaluateDraft", "tunnel.import", "tunnel.newDraft", "tunnel.duplicateDraft", "tunnel.setFavorite", "tunnel.findings", "tunnel.recordUsed", "tunnel.startOnLaunch",
	"logs.read", "logs.since", "profile.list", "profile.save", "profile.delete", "profile.duplicate",
	"group.list", "group.save", "group.delete", "group.duplicate", "group.start", "group.stop",
	"secret.list", "secret.set", "secret.delete", "secret.rename", "secret.forget", "prompt.list", "prompt.answer",
	"ssh.hosts", "ssh.resolve", "ssh.reload", "tool.list", "tool.candidates", "tool.setPath", "tool.download", "tool.downloadCancel", "tool.removeDownloaded", "settings.get", "settings.getAgent", "settings.setAgent", "settings.setShortcut", "settings.setUpdateChecks", "orphan.list", "orphan.stop", "config.overview", "config.path", "config.reload", "system.wake", "system.focus",
}

type OpenSavedParams struct {
	Purpose string `json:"purpose,omitempty"`
	ID      string `json:"id"`
}
type RunEphemeralParams struct {
	Purpose string       `json:"purpose,omitempty"`
	Tunnel  model.Tunnel `json:"tunnel"`
	// Detached is person-only: keep the tunnel running after the client
	// disconnects, until an explicit stop.
	Detached bool `json:"detached,omitempty"`
}
type RunEphemeralResult struct {
	ID string `json:"id"`
}
type PromoteTunnelParams struct {
	Purpose string `json:"purpose,omitempty"`
	ID      string `json:"id"`
	SavedID string `json:"savedId,omitempty"`
	Name    string `json:"name,omitempty"`
}

// Approval is a fingerprint-bound request, not a deferred/background execution.
// Code and Argv are omitted from MCP views. Only person clients can decide.
type Approval struct {
	ID            string    `json:"id"`
	Actor         Actor     `json:"actor"`
	Session       string    `json:"session,omitempty"`
	Purpose       string    `json:"purpose"`
	RequestedName string    `json:"requestedName"` // Untrusted agent-provided display name.
	Summary       string    `json:"summary"`
	TunnelID      string    `json:"tunnelId,omitempty"`
	Action        string    `json:"action"`
	Argv          []string  `json:"argv,omitempty"`
	Fingerprint   string    `json:"fingerprint"`
	Choices       []string  `json:"choices"`
	Code          string    `json:"code,omitempty"`
	Status        string    `json:"status"` // pending | approved | denied | timed_out | consumed
	Scope         string    `json:"scope,omitempty"`
	CreatedAt     time.Time `json:"createdAt"`
	ExpiresAt     time.Time `json:"expiresAt"`
}
type DecideApprovalParams struct {
	ID       string `json:"id"`
	Decision string `json:"decision"` // approve | deny
	Scope    string `json:"scope"`    // once | session | always
	Code     string `json:"code"`
}
type AuditReadParams struct {
	Limit  int       `json:"limit,omitempty"`
	After  uint64    `json:"after"`
	Actor  string    `json:"actor,omitempty"`
	Kind   string    `json:"kind,omitempty"` // gui | cli | mcp | daemon
	Tunnel string    `json:"tunnel,omitempty"`
	Since  time.Time `json:"since,omitempty"`
}
type AuditReadResult struct {
	Events []audit.Event `json:"events"`
	Next   uint64        `json:"next"`
	Oldest uint64        `json:"oldest"`
	Lost   bool          `json:"lost"`
}
