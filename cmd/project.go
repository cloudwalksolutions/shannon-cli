package cmd

import (
	"os"
	"path/filepath"
)

type project string

func (p project) name() string {
	return filepath.Base(string(p))
}

func (p project) has(pattern string) bool {
	found, _ := filepath.Glob(p.path(pattern))
	return len(found) > 0
}

func (p project) read(file string) string {
	contents, _ := os.ReadFile(p.path(file))
	return string(contents)
}

func (p project) write(file string, contents []byte) error {
	if err := os.MkdirAll(filepath.Dir(p.path(file)), 0o755); err != nil {
		return err
	}
	return os.WriteFile(p.path(file), contents, 0o644)
}

func (p project) path(file string) string {
	return filepath.Join(string(p), file)
}
