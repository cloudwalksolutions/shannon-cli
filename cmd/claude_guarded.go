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

func readResearchTools() string {
	var defaults struct{ Research struct{ Tools string } }
	data, _ := agentFiles.ReadFile("agent/extensions/claude-code/defaults.json")
	_ = json.Unmarshal(data, &defaults)
	return defaults.Research.Tools
}

type claudeFlag struct{ name, value string }

type claudeLauncher struct {
	name  string
	added []claudeFlag
}

func (l claudeLauncher) formatFile(p platform) (fileName, script string) {
	if p.isWindows() {
		return l.name + ".cmd", "@claude %*" + l.formatAdded(`"`) + "\r\n"
	}
	return l.name, "#!/bin/sh\nexec claude \"$@\"" + l.formatAdded("'") + "\n"
}

func (l claudeLauncher) formatAdded(quote string) string {
	added := ""
	for _, flag := range l.added {
		added += " " + flag.name + " " + quote + flag.value + quote
	}
	return added
}

func listClaudeLaunchers(denialsPath string) []claudeLauncher {
	denials := claudeFlag{"--settings", denialsPath}
	readOnlyTools := claudeFlag{"--tools", readResearchTools()}
	return []claudeLauncher{
		{"claude-guarded", []claudeFlag{denials}},
		{"claude-guarded-reader", []claudeFlag{readOnlyTools, denials}},
	}
}

func writeClaudeGuardFiles(env Env) error {
	settings, _ := json.MarshalIndent(map[string]any{"permissions": map[string]any{"deny": listClaudeCodeDenials()}}, "", "  ")
	denialsPath := env.shannonHome().path("bin", "claude-denials.json")
	if err := writeFileAtomic(denialsPath, settings, 0o600); err != nil {
		return err
	}
	for _, launcher := range listClaudeLaunchers(denialsPath) {
		fileName, script := launcher.formatFile(env.platform())
		if err := writeFileAtomic(env.shannonHome().path("bin", fileName), []byte(script), 0o755); err != nil {
			return err
		}
	}
	return nil
}
