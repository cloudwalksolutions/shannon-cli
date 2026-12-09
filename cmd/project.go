package cmd

import (
	"errors"
	"os"
	"path/filepath"
)

type project string

func (p project) name() string {
	return filepath.Base(string(p))
}

func (p project) has(pattern string) bool {
	dir, filePattern := filepath.Split(p.path(pattern))
	entries, _ := os.ReadDir(dir)
	for _, entry := range entries {
		if matches, _ := filepath.Match(filePattern, entry.Name()); matches {
			return true
		}
	}
	return false
}

func (p project) findSettingsFile(name string) (file string, exists bool) {
	if !p.has(name+".yaml") && p.has(name+".json") {
		return name + ".json", true
	}
	return name + ".yaml", p.has(name + ".yaml")
}

func (p project) isSameFile(one, other string) bool {
	first, err := os.Stat(p.path(one))
	if err != nil {
		return false
	}
	second, err := os.Stat(p.path(other))
	return err == nil && os.SameFile(first, second)
}

func (p project) readOrEmpty(file string) string {
	contents, _ := p.read(file)
	return contents
}

func (p project) read(file string) (string, error) {
	contents, err := os.ReadFile(p.path(file))
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	return string(contents), err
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
