package cli

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"text/tabwriter"

	"github.com/trieu04/devt-tunnel/internal/api"
	"github.com/trieu04/devt-tunnel/internal/core/checks"
)

func encodeJSON(out io.Writer, fields map[string]any) error {
	result := make(map[string]any, len(fields)+1)
	for key, value := range fields {
		result[key] = value
	}
	result["apiVersion"] = api.Version
	return json.NewEncoder(out).Encode(result)
}

func (a *app) writeJSON(fields map[string]any) error {
	if !a.daemonTargeted {
		return encodeJSON(a.io.Out, fields)
	}
	withContext := make(map[string]any, len(fields)+1)
	for key, value := range fields {
		withContext[key] = value
	}
	withContext["context"] = a.contextName()
	return encodeJSON(a.io.Out, withContext)
}

func (a *app) table(header []string, rows [][]string) error {
	w := tabwriter.NewWriter(a.io.Out, 0, 4, 2, ' ', 0)
	if _, err := fmt.Fprintln(w, strings.Join(header, "\t")); err != nil {
		return err
	}
	for _, row := range rows {
		if a.remote() {
			for i := range row {
				row[i] = a.remoteText(row[i])
			}
		}
		if _, err := fmt.Fprintln(w, strings.Join(row, "\t")); err != nil {
			return err
		}
	}
	return w.Flush()
}

func (a *app) diagnostic(format string, args ...any) {
	if !a.quiet {
		fmt.Fprintln(a.io.Err, a.remoteText(fmt.Sprintf(format, args...)))
	}
}

func (a *app) writeFindings(findings []checks.Finding) error {
	for _, finding := range findings {
		severity := string(finding.Severity)
		switch finding.Severity {
		case checks.Error:
			severity = a.color("31", severity)
		case checks.Warning:
			severity = a.color("33", severity)
		case checks.OK:
			severity = a.color("32", severity)
		}
		if _, err := fmt.Fprintf(a.io.Out, "%s: %s\n", severity, a.remoteText(finding.Message)); err != nil {
			return err
		}
	}
	return nil
}

func (a *app) remoteText(value string) string {
	if !a.remote() {
		return value
	}
	return stripControlSequences(value)
}

func stripControlSequences(value string) string {
	runes := []rune(value)
	var out strings.Builder
	out.Grow(len(value))
	for i := 0; i < len(runes); {
		r := runes[i]
		switch {
		case r == '\x1b':
			i = skipEscape(runes, i+1)
		case r == '\u009b':
			i = skipCSI(runes, i+1)
		case r == '\u009d' || r == '\u0090' || r == '\u0098' || r == '\u009e' || r == '\u009f':
			i = skipStringControl(runes, i+1)
		case r < 0x20:
			if r == '\t' || r == '\n' {
				out.WriteRune(r)
			}
			i++
		case r >= 0x7f && r <= 0x9f:
			i++
		default:
			out.WriteRune(r)
			i++
		}
	}
	return out.String()
}

func skipEscape(runes []rune, i int) int {
	if i >= len(runes) {
		return i
	}
	switch runes[i] {
	case '[':
		return skipCSI(runes, i+1)
	case ']', 'P', 'X', '^', '_':
		return skipStringControl(runes, i+1)
	default:
		return i + 1
	}
}

func skipCSI(runes []rune, i int) int {
	for i < len(runes) {
		r := runes[i]
		i++
		if r >= 0x40 && r <= 0x7e {
			break
		}
	}
	return i
}

func skipStringControl(runes []rune, i int) int {
	for i < len(runes) {
		if runes[i] == '\a' || runes[i] == '\u009c' {
			return i + 1
		}
		if runes[i] == '\x1b' && i+1 < len(runes) && runes[i+1] == '\\' {
			return i + 2
		}
		i++
	}
	return i
}
