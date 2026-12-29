package cmd

import (
	"bytes"
	"cmp"
	"embed"
	"fmt"
	"maps"
	"path"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

//go:embed specs
var specsFiles embed.FS

type suiteReader interface {
	readSuites(read specFile) ([]suite, error)
}

var suiteReaders = map[string]suiteReader{
	"ginkgo":     ginkgoReader{},
	"gherkin":    gherkinReader{},
	"gotest":     goTestReader{},
	"treesitter": treeSitterReader{},
}

type specFile struct {
	path    string
	source  []byte
	grammar string
	query   string
}

func (f specFile) nameFileSuite() string {
	return strings.TrimSuffix(path.Base(f.path), path.Ext(f.path))
}

type framework struct {
	Name     string
	Reader   string
	Files    []glob
	Contains string
	Query    string
	Layer    string
	Exact    exactListing
}

func (f framework) matchesName(file string) bool {
	return slices.ContainsFunc(f.Files, func(pattern glob) bool { return pattern.matches(file) })
}

func (f framework) matches(read specFile) bool {
	return f.matchesName(read.path) && bytes.Contains(read.source, []byte(f.Contains))
}

func (f framework) readSuites(read specFile) ([]suite, error) {
	return suiteReaders[f.Reader].readSuites(read)
}

type specSettings struct {
	Grammars    map[string]string
	Queries     map[string]string
	Skipped     []glob
	LargestFile int64 `yaml:"largestFile"`
	Manifests   []string
	Fallback    string `yaml:"fallbackLayer"`
	Layers      []layer
	Frameworks  []framework
}

const (
	userSpecSettings    = "specs"
	projectSpecSettings = ".shannon/specs"
)

type loadedSpecSettings struct {
	specSettings
	problems []error
}

func (env Env) loadSpecSettings() loadedSpecSettings {
	var loaded loadedSpecSettings
	defaults, _ := specsFiles.ReadFile("specs/defaults.yaml")
	_ = yaml.Unmarshal(defaults, &loaded.specSettings)
	loaded.Skipped = loadProjectSettings().Skipped
	loaded.overrideFrom(project(env.shannonHome().agentFolder()), userSpecSettings)
	loaded.overrideFrom(project(env.Project), projectSpecSettings)
	loaded.dropUnusableFrameworks()
	return loaded
}

func (l *loadedSpecSettings) dropUnusableFrameworks() {
	l.Frameworks = slices.DeleteFunc(l.Frameworks, func(each framework) bool {
		err := l.validateFramework(each)
		if err != nil {
			l.problems = append(l.problems, fmt.Errorf("left out the framework %s: %w", each.Name, err))
		}
		return err != nil
	})
}

func (s specSettings) validateFramework(checked framework) error {
	if _, isKnown := suiteReaders[checked.Reader]; !isKnown {
		return fmt.Errorf("there is no reader named %q", checked.Reader)
	}
	if _, isKnown := exactFormats[checked.Exact.Format]; !isKnown && len(checked.Exact.Command) > 0 {
		return fmt.Errorf("there is no exact format named %q", checked.Exact.Format)
	}
	if checked.Query == "" {
		return nil
	}
	written, isKnown := s.Queries[checked.Query]
	if !isKnown {
		return fmt.Errorf("there is no query named %q", checked.Query)
	}
	return validateQuery(written)
}

func (l *loadedSpecSettings) overrideFrom(folder project, name string) {
	file, exists := folder.findSettingsFile(name)
	if !exists {
		return
	}
	var own specSettings
	if err := yaml.Unmarshal([]byte(folder.readOrEmpty(file)), &own); err != nil {
		l.problems = append(l.problems, fmt.Errorf("left out the settings in %s: %w", folder.path(file), err))
		return
	}
	l.specSettings = l.overrideWith(own)
}

func (s specSettings) overrideWith(own specSettings) specSettings {
	s.Frameworks = overrideNamed(s.Frameworks, own.Frameworks, func(each framework) string { return each.Name })
	s.Layers = overrideNamed(s.Layers, own.Layers, func(each layer) string { return each.Name })
	s.Grammars = overrideKeys(s.Grammars, own.Grammars)
	s.Queries = overrideKeys(s.Queries, own.Queries)
	s.Skipped = overrideList(s.Skipped, own.Skipped)
	s.Manifests = overrideList(s.Manifests, own.Manifests)
	s.LargestFile = cmp.Or(own.LargestFile, s.LargestFile)
	s.Fallback = cmp.Or(own.Fallback, s.Fallback)
	return s
}

func overrideList[entry any](shipped, own []entry) []entry {
	if len(own) > 0 {
		return own
	}
	return shipped
}

func overrideKeys(shipped, own map[string]string) map[string]string {
	merged := maps.Clone(shipped)
	maps.Copy(merged, own)
	return merged
}

func overrideNamed[entry any](shipped, own []entry, name func(entry) string) []entry {
	isReplaced := func(earlier entry) bool {
		return slices.ContainsFunc(own, func(each entry) bool { return name(each) == name(earlier) })
	}
	return slices.Concat(own, slices.DeleteFunc(slices.Clone(shipped), isReplaced))
}

func (s specSettings) skipsFolder(folder string) bool {
	return slices.ContainsFunc(s.Skipped, func(pattern glob) bool { return pattern.matches(folder) })
}

func (s specSettings) matchesName(file string) bool {
	return slices.ContainsFunc(s.Frameworks, func(each framework) bool { return each.matchesName(file) })
}

func (s specSettings) findFramework(read specFile) (framework, bool) {
	at := slices.IndexFunc(s.Frameworks, func(each framework) bool { return each.matches(read) })
	if at < 0 {
		return framework{}, false
	}
	return s.Frameworks[at], true
}
