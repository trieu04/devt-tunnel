package platform

import (
	"os"
	"path/filepath"
)

// AskpassHelperPath returns the helper installed beside the current executable.
func AskpassHelperPath() string {
	name := "devt-tunnel-askpass"
	if filepath.Separator == '\\' {
		name += ".exe"
	}
	exe, err := os.Executable()
	if err != nil {
		return name
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return filepath.Join(filepath.Dir(exe), name)
}
