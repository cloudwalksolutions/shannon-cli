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
	folder, named := filepath.Split(p.path(pattern))
	held, _ := os.ReadDir(folder)
	for _, entry := range held {
		if matches, _ := filepath.Match(named, entry.Name()); matches {
			return true
		}
	}
	return false
}

func (p project) settingsFile(named string) (file string, written bool) {
	if !p.has(named+".yaml") && p.has(named+".json") {
		return named + ".json", true
	}
	return named + ".yaml", p.has(named + ".yaml")
}

func (p project) holdsAsOneFile(one, other string) bool {
	first, err := os.Stat(p.path(one))
	if err != nil {
		return false
	}
	second, err := os.Stat(p.path(other))
	return err == nil && os.SameFile(first, second)
}

func (p project) readWhatItCan(file string) string {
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
