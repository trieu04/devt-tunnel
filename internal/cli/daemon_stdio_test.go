package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/trieu04/devt-tunnel/internal/api"
)

func TestDaemonDialStdio(t *testing.T) {
	fakeDaemon(t, func(method string, _ json.RawMessage) (any, *api.Error) {
		return nil, api.NewError(api.Internal, "unexpected "+method)
	})
	hello := `{"jsonrpc":"2.0","id":1,"method":"daemon.hello","params":{"apiVersion":2,"client":{"kind":"cli","name":"test","version":"test"}}}` + "\n"
	var out, diagnostics bytes.Buffer
	code := Run(context.Background(), []string{"daemon", "dial-stdio", "--no-daemon-start"}, IO{In: strings.NewReader(hello), Out: &out, Err: &diagnostics}, Options{Version: "test"})
	if code != 0 || diagnostics.Len() != 0 {
		t.Fatalf("code=%d stderr=%s", code, &diagnostics)
	}
	var response api.Response
	if err := json.Unmarshal(out.Bytes(), &response); err != nil || response.Error != nil {
		t.Fatalf("response=%s err=%v", &out, err)
	}
	var result api.HelloResult
	if err := json.Unmarshal(response.Result, &result); err != nil || result.APIVersion != api.Version {
		t.Fatalf("hello=%+v err=%v", result, err)
	}
}

func TestDaemonDialStdioRefusesMCP(t *testing.T) {
	fakeDaemon(t, func(method string, _ json.RawMessage) (any, *api.Error) {
		return nil, api.NewError(api.Internal, "unexpected "+method)
	})
	hello := `{"jsonrpc":"2.0","id":7,"method":"daemon.hello","params":{"apiVersion":2,"client":{"kind":"mcp","name":"agent","version":"test"}}}` + "\n"
	var out, diagnostics bytes.Buffer
	code := Run(context.Background(), []string{"daemon", "dial-stdio", "--no-daemon-start"}, IO{In: strings.NewReader(hello), Out: &out, Err: &diagnostics}, Options{Version: "test"})
	if code != 1 {
		t.Fatalf("code=%d stderr=%s", code, &diagnostics)
	}
	var response api.Response
	if err := json.Unmarshal(out.Bytes(), &response); err != nil || response.Error == nil || response.Error.Data.Kind != api.PolicyDenied || string(response.ID) != "7" {
		t.Fatalf("response=%s err=%v", &out, err)
	}
}
