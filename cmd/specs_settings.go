package cmd

import (
	"bytes"
	"cmp"
	"embed"
	"fmt"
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

type optionsValidator interface {
	validateOptions(options yaml.Node) error
}

type specLister interface {
	parseListing(printed []byte) ([]exactSpec, error)
}

type specPlugin struct {
	name     string
	reader   suiteReader
	lister   specLister
	settings any
}

func (p specPlugin) readDefaults() []byte {
	defaults, _ := specsFiles.ReadFile(path.Join("specs", p.name, "defaults.yaml"))
	return defaults
}

type specFile struct {
	path    string
	source  []byte
	options yaml.Node
}

func (f specFile) nameFileSuite() string {
	return strings.TrimSuffix(path.Base(f.path), path.Ext(f.path))
}

type framework struct {
	Name     string
	Reader   string
	Options  yaml.Node
	Files    []glob
	Contains string
	Layer    string
	Exact    exactListing
	reader   suiteReader
	lister   specLister
}

func (f framework) matchesName(file string) bool {
	return slices.ContainsFunc(f.Files, func(pattern glob) bool { return pattern.matches(file) })
}

func (f framework) matches(read specFile) bool {
	return f.matchesName(read.path) && bytes.Contains(read.source, []byte(f.Contains))
}

func (f framework) readSuites(read specFile) ([]suite, error) {
	read.options = f.Options
	return f.reader.readSuites(read)
}

type specSettings struct {
	Plugins     map[string]yaml.Node
	Skipped     []glob
	LargestFile int64 `yaml:"largestFile"`
	Manifests   []string
	Fallback    string `yaml:"fallbackLayer"`
	Layers      []layer
	Frameworks  []framework
	plugins     []specPlugin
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
	loaded := loadedSpecSettings{specSettings: specSettings{plugins: newSpecPlugins()}}
	defaults, _ := specsFiles.ReadFile("specs/defaults.yaml")
	_ = loaded.overrideWithYAML(defaults)
	for _, each := range slices.Backward(loaded.plugins) {
		_ = loaded.overrideWithYAML(each.readDefaults())
	}
	loaded.Skipped = loadProjectSettings().Skipped
	loaded.overrideFrom(project(env.shannonHome().agentFolder()), userSpecSettings)
	loaded.overrideFrom(project(env.Project), projectSpecSettings)
	loaded.dropUnusableFrameworks()
	return loaded
}

func (l *loadedSpecSettings) dropUnusableFrameworks() {
	var usable []framework
	for _, each := range l.Frameworks {
		resolved, err := l.resolveFramework(each)
		if err != nil {
			l.problems = append(l.problems, fmt.Errorf("left out the framework %s: %w", each.Name, err))
			continue
		}
		usable = append(usable, resolved)
	}
	l.Frameworks = usable
}

func (s specSettings) findPlugin(name string) specPlugin {
	at := slices.IndexFunc(s.plugins, func(each specPlugin) bool { return each.name == name })
	if at < 0 {
		return specPlugin{}
	}
	return s.plugins[at]
}

func (s specSettings) resolveFramework(written framework) (framework, error) {
	if written.reader = s.findPlugin(written.Reader).reader; written.reader == nil {
		return written, fmt.Errorf("there is no reader named %q", written.Reader)
	}
	if written.lister = s.findPlugin(written.Exact.Lister).lister; written.lister == nil && len(written.Exact.Command) > 0 {
		return written, fmt.Errorf("there is no lister named %q", written.Exact.Lister)
	}
	if validates, takesOptions := written.reader.(optionsValidator); takesOptions {
		return written, validates.validateOptions(written.Options)
	}
	return written, nil
}

func (l *loadedSpecSettings) overrideFrom(folder project, name string) {
	file, exists := folder.findSettingsFile(name)
	if !exists {
		return
	}
	if err := l.overrideWithYAML([]byte(folder.readOrEmpty(file))); err != nil {
		l.problems = append(l.problems, fmt.Errorf("left out the settings in %s: %w", folder.path(file), err))
	}
}

func (l *loadedSpecSettings) overrideWithYAML(written []byte) error {
	var own specSettings
	if err := yaml.Unmarshal(written, &own); err != nil {
		return err
	}
	l.specSettings = l.overrideWith(own)
	for _, each := range l.plugins {
		if section, isSet := own.Plugins[each.name]; isSet && each.settings != nil {
			if err := section.Decode(each.settings); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s specSettings) overrideWith(own specSettings) specSettings {
	s.Frameworks = overrideNamed(s.Frameworks, own.Frameworks, func(each framework) string { return each.Name })
	s.Layers = overrideNamed(s.Layers, own.Layers, func(each layer) string { return each.Name })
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
