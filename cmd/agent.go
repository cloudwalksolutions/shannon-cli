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
var content embed.FS

var setAsideOnceWhenReplaced = []string{"extensions/pi-permission-system/config.json"}

func setAsideWhatIsReplaced(shannons string, shipped []byte) {
	held, err := os.ReadFile(shannons)
	if err != nil || bytes.Equal(held, shipped) {
		return
	}
	aside := shannons + ".replaced"
	if _, err := os.Stat(aside); errors.Is(err, os.ErrNotExist) {
		_ = os.Rename(shannons, aside)
	}
}

func agentDir(env Env) string {
	return env.shannonHome().agentDir()
}

func agentDirVariable(env Env) string {
	return "PI_CODING_AGENT_DIR=" + agentDir(env)
}

const rulesFile = "AGENTS.md"

func readOwnRules(env Env) ([]byte, error) {
	own, err := os.ReadFile(env.shannonHome().file(rulesFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	return append([]byte("\n# Your own rules\n\n"), own...), err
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
		if slices.Contains(setAsideOnceWhenReplaced, name) {
			setAsideWhatIsReplaced(target, data)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		return replaceWhole(target, data, 0o600)
	})
}
