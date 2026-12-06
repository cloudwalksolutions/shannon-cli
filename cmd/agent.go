package cmd

import (
	"embed"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

//go:embed all:agent
var content embed.FS

var usersAfterFirstStart = []string{"extensions/pi-permission-system/config.json"}

func agentDir(env Env) string {
	return filepath.Join(env.Home, ".shannon", "agent")
}

func agentDirVariable(env Env) string {
	return "PI_CODING_AGENT_DIR=" + agentDir(env)
}

const rulesFile = "AGENTS.md"

func ownRules(env Env) []byte {
	own, err := os.ReadFile(filepath.Join(env.Home, ".shannon", rulesFile))
	if err != nil {
		return nil
	}
	return append([]byte("\n# Your own rules\n\n"), own...)
}

func restore(dir string, ownRules []byte) error {
	return fs.WalkDir(content, "agent", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		data, _ := content.ReadFile(path)
		name := strings.TrimPrefix(path, "agent/")
		if name == rulesFile {
			data = slices.Concat(data, ownRules)
		}
		target := filepath.Join(dir, name)
		if _, err := os.Stat(target); err == nil && slices.Contains(usersAfterFirstStart, name) {
			return nil
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o600)
	})
}
