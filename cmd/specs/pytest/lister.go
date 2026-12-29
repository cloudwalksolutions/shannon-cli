// Package pytest is the plugin for Python tests written for pytest. It reads
// them through the treesitter plugin, with a query and grammar it ships as
// settings.
package pytest

import (
	_ "embed"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
)

//go:embed defaults.yaml
var defaults []byte

// NewPlugin returns the plugin named pytest. Its lister parses what
// pytest --collect-only -q prints, one test id per line.
func NewPlugin() specs.Plugin {
	return specs.Plugin{Name: "pytest", Lister: lister{}, Defaults: defaults}
}

const (
	nameSeparator = "::"
	parameterMark = "["
)

type lister struct{}

func (lister) ParseListing(printed []byte) ([]specs.ExactSpec, error) {
	var listed []specs.ExactSpec
	for line := range strings.Lines(string(printed)) {
		names := strings.Split(strings.TrimSpace(line), nameSeparator)
		if len(names) < 2 {
			continue
		}
		name := names[len(names)-1]
		nameWritten, _, _ := strings.Cut(name, parameterMark)
		converted := specs.ExactSpec{File: names[0], NameWritten: nameWritten, Spec: specs.Spec{Name: name}}
		for _, suite := range names[1 : len(names)-1] {
			converted.Suites = append(converted.Suites, specs.ExactSuite{Name: suite})
		}
		listed = append(listed, converted)
	}
	return listed, nil
}
