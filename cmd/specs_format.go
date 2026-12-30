package cmd

import (
	"fmt"
	"slices"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
)

const indentStep = "  "

type servicesFormat interface {
	formatServices(listed []specs.Service) []string
}

type specsFormat struct {
	verbose bool
}

func (f specsFormat) formatServices(listed []specs.Service) []string {
	var lines []string
	for _, each := range listed {
		lines = append(lines, f.formatService(each)...)
	}
	return lines
}

func (f specsFormat) formatService(listed specs.Service) []string {
	lines := []string{listed.Folder}
	for _, each := range listed.Layers {
		lines = append(lines, indentStep+each.Name)
		lines = append(lines, f.formatFiles(each.Files, listed.Folder, indentStep+indentStep)...)
	}
	return lines
}

func (f specsFormat) formatFiles(files []specs.SuiteFile, serviceFolder, indent string) []string {
	if !f.verbose {
		return f.formatSuites(specs.MergeSuites(listSuites(files)), indent)
	}
	var lines []string
	for _, each := range files {
		heading := fmt.Sprintf("%s%s (%s)", indent, strings.TrimPrefix(each.Path, serviceFolder+"/"), each.Framework.Name)
		lines = append(append(lines, heading), f.formatSuites(each.Suites, indent+indentStep)...)
	}
	return lines
}

func listSuites(files []specs.SuiteFile) []specs.Suite {
	var suites []specs.Suite
	for _, each := range files {
		suites = append(suites, each.Suites...)
	}
	return suites
}

func (f specsFormat) formatSuites(suites []specs.Suite, indent string) []string {
	var lines []string
	for _, each := range suites {
		lines = append(lines, indent+each.Name)
		for _, listed := range each.Specs {
			lines = append(lines, indent+indentStep+f.formatSpec(listed))
		}
		lines = append(lines, f.formatSuites(each.Suites, indent+indentStep)...)
	}
	return lines
}

var statesAlwaysShown = []specs.State{specs.Pending, specs.Skipped, specs.Generated}

func (f specsFormat) formatSpec(listed specs.Spec) string {
	formatted := listed.Name
	if slices.Contains(statesAlwaysShown, listed.State) || (f.verbose && listed.State != specs.Enforced) {
		formatted += " [" + string(listed.State) + "]"
	}
	if !f.verbose {
		return formatted
	}
	formatted += fmt.Sprintf(" :%d", listed.Line)
	for _, tag := range listed.Tags {
		formatted += " " + formatTag(tag)
	}
	return formatted
}

const (
	tagMark     = "#"
	gherkinMark = "@"
)

func formatTag(tag string) string {
	if strings.HasPrefix(tag, gherkinMark) {
		return tag
	}
	return tagMark + tag
}
