package cmd

import (
	"encoding/json"
	"slices"
	"strings"
)

func pathsDeniedToTheAgent() []string {
	var shipped struct {
		Permission struct{ Path map[string]string }
	}
	held, _ := content.ReadFile("agent/extensions/pi-permission-system/config.json")
	_ = json.Unmarshal(held, &shipped)
	var denied []string
	for path, verdict := range shipped.Permission.Path {
		if verdict == "deny" {
			denied = append(denied, path)
		}
	}
	slices.Sort(denied)
	return denied
}

func asClaudeCodeWritesIt(path string) string {
	if rest, anywhere := strings.CutPrefix(path, "*"); anywhere {
		path = "**/" + strings.TrimPrefix(rest, "/")
		if strings.HasPrefix(rest, ".") {
			path = "**/*" + rest
		}
	}
	if folder, everythingIn := strings.CutSuffix(path, "/*"); everythingIn {
		path = folder + "/**"
	}
	return path
}

func listClaudeCodeDenials() []string {
	var deny []string
	for _, path := range pathsDeniedToTheAgent() {
		deny = append(deny, "Read("+asClaudeCodeWritesIt(path)+")", "Edit("+asClaudeCodeWritesIt(path)+")")
	}
	return deny
}

func writeClaudeCodeLauncher(on platform, denials string) (name, launcher string) {
	if on.isWindows() {
		return "claude-guarded.cmd", "@claude %* --settings \"" + denials + "\"\r\n"
	}
	return "claude-guarded", "#!/bin/sh\nexec claude \"$@\" --settings '" + denials + "'\n"
}

func guardClaudeCode(env Env) error {
	settings, _ := json.MarshalIndent(map[string]any{"permissions": map[string]any{"deny": listClaudeCodeDenials()}}, "", "  ")
	denials := env.shannonHome().file("bin", "claude-denials.json")
	if err := replaceWhole(denials, settings, 0o600); err != nil {
		return err
	}
	name, launcher := writeClaudeCodeLauncher(env.platform(), denials)
	return replaceWhole(env.shannonHome().file("bin", name), []byte(launcher), 0o755)
}
