package cmd

import (
	"bytes"
	"embed"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

//go:embed all:agent
var agentFiles embed.FS

var backedUpFiles = []string{"extensions/pi-permission-system/config.json"}

var retiredFiles = []string{"prompts/plan.md", "prompts/pr.md"}

func backUpIfChanged(path string, shipped []byte) {
	current, err := os.ReadFile(path)
	if err != nil || bytes.Equal(current, shipped) {
		return
	}
	backup := path + ".replaced"
	if _, err := os.Stat(backup); errors.Is(err, os.ErrNotExist) {
		_ = os.Rename(path, backup)
	}
}

const rulesFile = "AGENTS.md"

func readUserRules(env Env) ([]byte, error) {
	rules, err := os.ReadFile(env.shannonHome().path(rulesFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	return append([]byte("\n# Your own rules\n\n"), rules...), err
}

func (a agentFolder) writeAgentFiles(userRules []byte) error {
	for _, name := range retiredFiles {
		_ = os.Remove(a.path(name))
	}
	return fs.WalkDir(agentFiles, "agent", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		data, _ := agentFiles.ReadFile(path)
		name := strings.TrimPrefix(path, "agent/")
		if name == rulesFile {
			data = slices.Concat(data, userRules)
		}
		target := a.path(name)
		if slices.Contains(backedUpFiles, name) {
			backUpIfChanged(target, data)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		return writeFileAtomic(target, data, 0o600)
	})
}
