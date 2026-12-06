package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
)

var packages = []any{
	"npm:pi-subagents",
	"npm:pi-web-access",
	"npm:@gotgenes/pi-permission-system",
	"npm:@plannotator/pi-extension",
	"npm:@juicesharp/rpiv-todo",
	"npm:@dietrichgebert/ponytail",
	"npm:@juicesharp/rpiv-ask-user-question",
	"npm:pi-background-tasks@2.6.9",
}

var retired = []any{
	"npm:@pi-archimedes/image-paste",
}

func settle(dir string, model Model, agent string) error {
	path := filepath.Join(dir, "settings.json")
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		data, err = json.Marshal(map[string]any{
			"defaultProvider":      "shannon",
			"defaultModel":         model.ID,
			"defaultThinkingLevel": "off",
		})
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
		if !slices.Contains(merged, source) && !slices.Contains(retired, source) {
			merged = append(merged, source)
		}
	}
	settings["packages"] = merged
	delete(settings, "selfUpdateCommand")
	if _, chosen := settings["quietStartup"]; !chosen {
		settings["quietStartup"] = true
	}
	if _, chosen := settings["shellPath"]; !chosen {
		var installed struct{ ShellPath string }
		data, _ := os.ReadFile(filepath.Join(agent, "settings.json"))
		if json.Unmarshal(data, &installed) == nil && installed.ShellPath != "" {
			settings["shellPath"] = installed.ShellPath
		}
	}
	written, _ := json.MarshalIndent(settings, "", "  ")
	return os.WriteFile(path, written, 0o600)
}
