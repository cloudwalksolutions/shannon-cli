package cmd

import (
	"bytes"

	gherkin "github.com/cucumber/gherkin/go/v43"
	messages "github.com/cucumber/messages/go/v35"
)

type gherkinReader struct{}

func (gherkinReader) readSuites(read specFile) ([]suite, error) {
	document, err := gherkin.ParseGherkinDocument(bytes.NewReader(read.source), (&messages.Incrementing{}).NewId)
	if err != nil || document.Feature == nil {
		return nil, err
	}
	feature := suite{
		name: document.Feature.Name,
		line: int(document.Feature.Location.Line),
		tags: listTagNames(document.Feature.Tags),
	}
	for _, child := range document.Feature.Children {
		feature.specs = append(feature.specs, convertScenario(child.Scenario)...)
		feature.suites = append(feature.suites, convertRule(child.Rule)...)
	}
	return []suite{feature}, nil
}

func listTagNames(tags []*messages.Tag) []string {
	var names []string
	for _, each := range tags {
		names = append(names, each.Name)
	}
	return names
}

func convertRule(rule *messages.Rule) []suite {
	if rule == nil {
		return nil
	}
	converted := suite{name: rule.Name, line: int(rule.Location.Line), tags: listTagNames(rule.Tags)}
	for _, child := range rule.Children {
		converted.specs = append(converted.specs, convertScenario(child.Scenario)...)
	}
	return []suite{converted}
}

func convertScenario(scenario *messages.Scenario) []spec {
	if scenario == nil {
		return nil
	}
	return []spec{{name: scenario.Name, line: int(scenario.Location.Line), tags: listTagNames(scenario.Tags)}}
}
