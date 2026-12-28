package cmd

import (
	"embed"
	"regexp"
	"slices"
	"sync"

	"gopkg.in/yaml.v3"
)

//go:embed project
var projectFiles embed.FS

type textPattern struct{ *regexp.Regexp }

func (p *textPattern) UnmarshalYAML(written *yaml.Node) (err error) {
	p.Regexp, err = regexp.Compile(written.Value)
	return err
}

type markerFileRunner struct {
	Files  []string
	Runner program
}

type declaredRunner struct {
	File    string
	Pattern textPattern
	Runner  program
}

type projectSettings struct {
	Skipped         []glob
	RunnerScripts   textPattern        `yaml:"runnerScripts"`
	MarkerRunners   []markerFileRunner `yaml:"runnersByMarkerFile"`
	DeclaredRunners []declaredRunner   `yaml:"runnersDeclaredInFile"`
}

var loadProjectSettings = sync.OnceValue(func() projectSettings {
	var settings projectSettings
	defaults, _ := projectFiles.ReadFile("project/defaults.yaml")
	_ = yaml.Unmarshal(defaults, &settings)
	return settings
})

func (s projectSettings) skipsFolder(folder string) bool {
	return slices.ContainsFunc(s.Skipped, func(pattern glob) bool { return pattern.matches(folder) })
}
