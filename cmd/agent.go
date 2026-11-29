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

func restore(dir string) error {
	return fs.WalkDir(content, "agent", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		data, _ := content.ReadFile(path)
		name := strings.TrimPrefix(path, "agent/")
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
