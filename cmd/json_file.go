package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

func updateJSONFile(path string, update func(file map[string]any) error) error {
	file := map[string]any{}
	data, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(data, &file)
	}
	if err == nil && file == nil {
		err = errors.New("it holds no settings")
	}
	if errors.Is(err, os.ErrNotExist) {
		err = nil
	}
	if err == nil {
		err = update(file)
	}
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	encoded, _ := json.MarshalIndent(file, "", "  ")
	return writeFileAtomic(path, encoded, 0o600)
}

func readKey[T any](file map[string]any, name string) (T, error) {
	var zero T
	value, exists := file[name]
	if !exists {
		return zero, nil
	}
	typed, ok := value.(T)
	if !ok {
		return zero, fmt.Errorf("%s is not written as Shannon expects", name)
	}
	return typed, nil
}

func readOrCreateSection(file map[string]any, name string) (map[string]any, error) {
	section, err := readKey[map[string]any](file, name)
	if err != nil {
		return nil, err
	}
	if section == nil {
		section = map[string]any{}
		file[name] = section
	}
	return section, nil
}

func writeFileAtomic(path string, data []byte, mode os.FileMode) error {
	if current, err := os.ReadFile(path); err == nil && bytes.Equal(current, data) {
		return nil
	}
	if target, err := filepath.EvalSymlinks(path); err == nil {
		path = target
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	temp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	_, err = temp.Write(data)
	err = errors.Join(err, temp.Chmod(mode), temp.Close())
	if err == nil {
		err = os.Rename(temp.Name(), path)
	}
	if err != nil {
		_ = os.Remove(temp.Name())
	}
	return err
}
