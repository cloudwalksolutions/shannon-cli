package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
)

const defaults = `{
  "defaultProvider": "shannon",
  "defaultModel": "qwen3.6-35b-a3b",
  "defaultThinkingLevel": "off",
  "selfUpdateCommand": ["brew", "upgrade", "pi-coding-agent"]
}`

var packages = []any{
	"npm:pi-subagents",
	"npm:pi-web-access",
	"npm:@gotgenes/pi-permission-system",
	"npm:@plannotator/pi-extension",
	"npm:@juicesharp/rpiv-todo",
	"npm:@dietrichgebert/ponytail",
	"npm:@juicesharp/rpiv-ask-user-question",
	"npm:@pi-archimedes/image-paste",
	"npm:pi-background-tasks@2.6.9",
}

func settle(dir string) error {
	path := filepath.Join(dir, "settings.json")
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		data, err = []byte(defaults), nil
	}
	if err != nil {
		return err
	}
	settings := map[string]any{}
	if err := json.Unmarshal(data, &settings); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	theirs, _ := settings["packages"].([]any)
	merged := slices.Clone(packages)
	for _, source := range theirs {
		if !slices.Contains(merged, source) {
			merged = append(merged, source)
		}
	}
	settings["packages"] = merged
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	written, _ := json.MarshalIndent(settings, "", "  ")
	return os.WriteFile(path, written, 0o600)
}
