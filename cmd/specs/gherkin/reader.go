// Package gherkin is the plugin that reads Gherkin feature files, whichever
// library runs them: cucumber-js, godog, behave or pytest-bdd.
package gherkin

import (
	"bytes"
	_ "embed"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
	cucumber "github.com/cucumber/gherkin/go/v43"
	messages "github.com/cucumber/messages/go/v35"
)

//go:embed defaults.yaml
var defaults []byte

// NewPlugin returns the plugin named gherkin. Its reader lists a feature as a
// suite, each rule as a suite inside it and each scenario as a spec.
func NewPlugin() specs.Plugin {
	return specs.Plugin{Name: "gherkin", Reader: reader{}, Defaults: defaults}
}

type reader struct{}

func (reader) ReadSuites(read specs.File) ([]specs.Suite, error) {
	document, err := cucumber.ParseGherkinDocument(bytes.NewReader(read.Source), (&messages.Incrementing{}).NewId)
	if err != nil || document.Feature == nil {
		return nil, err
	}
	feature := specs.Suite{
		Name: document.Feature.Name,
		Line: int(document.Feature.Location.Line),
		Tags: listTagNames(document.Feature.Tags),
	}
	for _, child := range document.Feature.Children {
		feature.Specs = append(feature.Specs, convertScenario(child.Scenario)...)
		feature.Suites = append(feature.Suites, convertRule(child.Rule)...)
	}
	return []specs.Suite{feature}, nil
}

func listTagNames(tags []*messages.Tag) []string {
	var names []string
	for _, each := range tags {
		names = append(names, each.Name)
	}
	return names
}

func convertRule(rule *messages.Rule) []specs.Suite {
	if rule == nil {
		return nil
	}
	converted := specs.Suite{Name: rule.Name, Line: int(rule.Location.Line), Tags: listTagNames(rule.Tags)}
	for _, child := range rule.Children {
		converted.Specs = append(converted.Specs, convertScenario(child.Scenario)...)
	}
	return []specs.Suite{converted}
}

func convertScenario(scenario *messages.Scenario) []specs.Spec {
	if scenario == nil {
		return nil
	}
	return []specs.Spec{{Name: scenario.Name, Line: int(scenario.Location.Line), Tags: listTagNames(scenario.Tags)}}
}
