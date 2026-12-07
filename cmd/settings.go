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
	"npm:@juicesharp/rpiv-ask-user-question",
	"npm:pi-background-tasks",
}

var retired = []any{
	"npm:@pi-archimedes/image-paste",
	"npm:@dietrichgebert/ponytail",
	"npm:pi-background-tasks@2.6.9",
	"npm:pi-background-tasks@2.6.10",
}

type agentSettings map[string]any

func (settings agentSettings) keepOurPackagesBesideTheirs() {
	theirs, _ := settings["packages"].([]any)
	merged := slices.Clone(packages)
	for _, source := range theirs {
		if !slices.Contains(merged, source) && !slices.Contains(retired, source) {
			merged = append(merged, source)
		}
	}
	settings["packages"] = merged
}

func (settings agentSettings) unlessChosen(setting string, ours any) {
	if _, chosen := settings[setting]; !chosen {
		settings[setting] = ours
	}
}

func shellTheAgentWasInstalledWith(agent string) string {
	var installed struct{ ShellPath string }
	data, _ := os.ReadFile(filepath.Join(agent, "settings.json"))
	_ = json.Unmarshal(data, &installed)
	return installed.ShellPath
}

func keepAgentSettingsAsShannonNeeds(dir string, model Model, agent string) error {
	path := filepath.Join(dir, "settings.json")
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		data, err = []byte("{}"), nil
	}
	if err != nil {
		return err
	}
	settings := agentSettings{}
	if err := json.Unmarshal(data, &settings); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	settings.keepOurPackagesBesideTheirs()
	delete(settings, "selfUpdateCommand")
	settings.unlessChosen("defaultProvider", "shannon")
	settings.unlessChosen("defaultModel", model.ID)
	settings.unlessChosen("defaultThinkingLevel", "off")
	settings.unlessChosen("quietStartup", true)
	if shell := shellTheAgentWasInstalledWith(agent); shell != "" {
		settings.unlessChosen("shellPath", shell)
	}
	written, _ := json.MarshalIndent(settings, "", "  ")
	return os.WriteFile(path, written, 0o600)
}
