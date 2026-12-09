package cmd

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
)

var requiredPackages = []any{
	"npm:pi-subagents",
	"npm:pi-web-access",
	"npm:@gotgenes/pi-permission-system",
	"npm:@plannotator/pi-extension",
	"npm:@juicesharp/rpiv-todo",
	"npm:@juicesharp/rpiv-ask-user-question",
	"npm:pi-background-tasks",
}

var retiredPackages = []any{
	"npm:@pi-archimedes/image-paste",
	"npm:@dietrichgebert/ponytail",
	"npm:pi-background-tasks@2.6.9",
	"npm:pi-background-tasks@2.6.10",
}

type agentSettings map[string]any

func (s agentSettings) mergePackages() error {
	existing, err := readKey[[]any](s, "packages")
	if err != nil {
		return err
	}
	merged := slices.Clone(requiredPackages)
	for _, pkg := range existing {
		if !hasPackage(merged, pkg) && !hasPackage(retiredPackages, pkg) {
			merged = append(merged, pkg)
		}
	}
	s["packages"] = merged
	return nil
}

func hasPackage(packages []any, pkg any) bool {
	return slices.ContainsFunc(packages, func(each any) bool { return reflect.DeepEqual(each, pkg) })
}

func (s agentSettings) setDefault(key string, value any) {
	if _, isSet := s[key]; !isSet {
		s[key] = value
	}
}

func readInstalledShellPath(agentDir string) string {
	var installed struct{ ShellPath string }
	data, _ := os.ReadFile(filepath.Join(agentDir, "settings.json"))
	_ = json.Unmarshal(data, &installed)
	return installed.ShellPath
}

func (a agentFolder) updateSettings(model Model, installedAgentDir string) error {
	return updateJSONFile(a.path("settings.json"), func(file map[string]any) error {
		settings := agentSettings(file)
		if err := settings.mergePackages(); err != nil {
			return err
		}
		delete(settings, "selfUpdateCommand")
		settings.setDefault("defaultProvider", "shannon")
		settings.setDefault("defaultModel", model.ID)
		settings.setDefault("defaultThinkingLevel", "off")
		settings.setDefault("quietStartup", true)
		if shell := readInstalledShellPath(installedAgentDir); shell != "" {
			settings.setDefault("shellPath", shell)
		}
		return nil
	})
}
