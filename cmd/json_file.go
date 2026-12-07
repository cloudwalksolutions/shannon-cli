package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

func changeJSONFile(path string, change func(file map[string]any)) error {
	file := map[string]any{}
	held, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(held, &file)
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("%s: %w", path, err)
	}
	change(file)
	changed, _ := json.MarshalIndent(file, "", "  ")
	return replaceWhole(path, changed, 0o600)
}

func replaceWhole(path string, data []byte, mode os.FileMode) error {
	if held, err := os.ReadFile(path); err == nil && bytes.Equal(held, data) {
		return nil
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	beside := path + ".new"
	if err := os.WriteFile(beside, data, mode); err != nil {
		return err
	}
	return os.Rename(beside, path)
}
