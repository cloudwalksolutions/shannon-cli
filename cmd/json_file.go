package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

func changeJSONFile(path string, change func(file map[string]any) error) error {
	file := map[string]any{}
	held, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(held, &file)
	}
	if err == nil && file == nil {
		err = errors.New("it holds no settings")
	}
	if errors.Is(err, os.ErrNotExist) {
		err = nil
	}
	if err == nil {
		err = change(file)
	}
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	changed, _ := json.MarshalIndent(file, "", "  ")
	return replaceWhole(path, changed, 0o600)
}

func takePart[Part any](file map[string]any, name string) (Part, error) {
	var none Part
	held, there := file[name]
	if !there {
		return none, nil
	}
	part, fits := held.(Part)
	if !fits {
		return none, fmt.Errorf("%s is not written as Shannon expects", name)
	}
	return part, nil
}

func openSection(file map[string]any, name string) (map[string]any, error) {
	section, err := takePart[map[string]any](file, name)
	if err != nil {
		return nil, err
	}
	if section == nil {
		section = map[string]any{}
		file[name] = section
	}
	return section, nil
}

func replaceWhole(path string, data []byte, mode os.FileMode) error {
	if held, err := os.ReadFile(path); err == nil && bytes.Equal(held, data) {
		return nil
	}
	if linkedTo, err := filepath.EvalSymlinks(path); err == nil {
		path = linkedTo
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	beside, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	_, err = beside.Write(data)
	err = errors.Join(err, beside.Chmod(mode), beside.Close())
	if err == nil {
		err = os.Rename(beside.Name(), path)
	}
	if err != nil {
		_ = os.Remove(beside.Name())
	}
	return err
}
