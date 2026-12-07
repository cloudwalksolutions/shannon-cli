package cmd

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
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

func (settings agentSettings) keepOurPackagesBesideTheirs() error {
	theirs, err := takePart[[]any](settings, "packages")
	if err != nil {
		return err
	}
	merged := slices.Clone(packages)
	for _, source := range theirs {
		if !holds(merged, source) && !holds(retired, source) {
			merged = append(merged, source)
		}
	}
	settings["packages"] = merged
	return nil
}

func holds(sources []any, source any) bool {
	return slices.ContainsFunc(sources, func(held any) bool { return reflect.DeepEqual(held, source) })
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
	return changeJSONFile(filepath.Join(dir, "settings.json"), func(file map[string]any) error {
		settings := agentSettings(file)
		if err := settings.keepOurPackagesBesideTheirs(); err != nil {
			return err
		}
		delete(settings, "selfUpdateCommand")
		settings.unlessChosen("defaultProvider", "shannon")
		settings.unlessChosen("defaultModel", model.ID)
		settings.unlessChosen("defaultThinkingLevel", "off")
		settings.unlessChosen("quietStartup", true)
		if shell := shellTheAgentWasInstalledWith(agent); shell != "" {
			settings.unlessChosen("shellPath", shell)
		}
		return nil
	})
}
