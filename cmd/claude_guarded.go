package cmd

import (
	"encoding/json"
	"slices"
	"strings"
)

func listDeniedPaths() []string {
	var config struct {
		Permission struct{ Path map[string]string }
	}
	data, _ := agentFiles.ReadFile("agent/extensions/pi-permission-system/config.json")
	_ = json.Unmarshal(data, &config)
	var denied []string
	for path, verdict := range config.Permission.Path {
		if verdict == "deny" {
			denied = append(denied, path)
		}
	}
	slices.Sort(denied)
	return denied
}

func convertToClaudeGlob(path string) string {
	if rest, isAnywhere := strings.CutPrefix(path, "*"); isAnywhere {
		path = "**/" + strings.TrimPrefix(rest, "/")
		if strings.HasPrefix(rest, ".") {
			path = "**/*" + rest
		}
	}
	if dir, isWholeDir := strings.CutSuffix(path, "/*"); isWholeDir {
		path = dir + "/**"
	}
	return path
}

func listClaudeCodeDenials() []string {
	var deny []string
	for _, path := range listDeniedPaths() {
		deny = append(deny, "Read("+convertToClaudeGlob(path)+")", "Edit("+convertToClaudeGlob(path)+")")
	}
	return deny
}

func formatClaudeLauncher(p platform, settingsPath string) (name, script string) {
	if p.isWindows() {
		return "claude-guarded.cmd", "@claude %* --settings \"" + settingsPath + "\"\r\n"
	}
	return "claude-guarded", "#!/bin/sh\nexec claude \"$@\" --settings '" + settingsPath + "'\n"
}

func writeClaudeGuardFiles(env Env) error {
	settings, _ := json.MarshalIndent(map[string]any{"permissions": map[string]any{"deny": listClaudeCodeDenials()}}, "", "  ")
	settingsPath := env.shannonHome().path("bin", "claude-denials.json")
	if err := writeFileAtomic(settingsPath, settings, 0o600); err != nil {
		return err
	}
	name, script := formatClaudeLauncher(env.platform(), settingsPath)
	return writeFileAtomic(env.shannonHome().path("bin", name), []byte(script), 0o755)
}
