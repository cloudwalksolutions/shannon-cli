// Package vitest is the plugin for tests written for Vitest. It reads them
// through the treesitter plugin.
package vitest

import (
	_ "embed"
	"encoding/json"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
)

//go:embed defaults.yaml
var defaults []byte

// NewPlugin returns the plugin named vitest. Its lister parses what
// vitest list --json --includeTaskLocation prints.
func NewPlugin() specs.Plugin {
	return specs.Plugin{Name: "vitest", Lister: lister{}, Defaults: defaults}
}

const suiteSeparator = " > "

type lister struct{}

func (lister) ParseListing(printed []byte) ([]specs.ExactSpec, error) {
	var tests []struct {
		Name     string
		File     string
		Location struct{ Line int }
	}
	if err := json.Unmarshal(printed, &tests); err != nil {
		return nil, err
	}
	var listed []specs.ExactSpec
	for _, each := range tests {
		names := strings.Split(each.Name, suiteSeparator)
		converted := specs.ExactSpec{File: each.File, Spec: specs.Spec{Name: names[len(names)-1], Line: each.Location.Line}}
		for _, name := range names[:len(names)-1] {
			converted.Suites = append(converted.Suites, specs.ExactSuite{Name: name})
		}
		listed = append(listed, converted)
	}
	return listed, nil
}
