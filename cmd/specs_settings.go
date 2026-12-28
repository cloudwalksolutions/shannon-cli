package cmd

import (
	"bytes"
	"embed"
	"slices"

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

type framework struct {
	Name     string
	Reader   string
	Files    []glob
	Contains string
	Query    string
	Layer    string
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
	Layers      []layer
	Frameworks  []framework
}

func loadSpecSettings() specSettings {
	var settings specSettings
	defaults, _ := specsFiles.ReadFile("specs/defaults.yaml")
	_ = yaml.Unmarshal(defaults, &settings)
	return settings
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
