package cmd

import (
	"fmt"
	"strings"
)

const indentStep = "  "

type specsFormat struct {
	verbose bool
}

func (f specsFormat) formatService(listed service) []string {
	lines := []string{listed.folder}
	for _, each := range listed.layers {
		lines = append(lines, indentStep+each.Name)
		lines = append(lines, f.formatFiles(each.files, listed.folder, indentStep+indentStep)...)
	}
	return lines
}

func (f specsFormat) formatFiles(files []suiteFile, serviceFolder, indent string) []string {
	if !f.verbose {
		return f.formatSuites(mergeSuites(listSuites(files)), indent)
	}
	var lines []string
	for _, each := range files {
		heading := fmt.Sprintf("%s%s (%s)", indent, strings.TrimPrefix(each.path, serviceFolder+"/"), each.framework.Name)
		lines = append(append(lines, heading), f.formatSuites(each.suites, indent+indentStep)...)
	}
	return lines
}

func listSuites(files []suiteFile) []suite {
	var suites []suite
	for _, each := range files {
		suites = append(suites, each.suites...)
	}
	return suites
}

func (f specsFormat) formatSuites(suites []suite, indent string) []string {
	var lines []string
	for _, each := range suites {
		lines = append(lines, indent+each.name)
		for _, listed := range each.specs {
			lines = append(lines, indent+indentStep+f.formatSpec(listed))
		}
		lines = append(lines, f.formatSuites(each.suites, indent+indentStep)...)
	}
	return lines
}

func (f specsFormat) formatSpec(listed spec) string {
	formatted := listed.name
	if listed.state != enforced {
		formatted += " [" + string(listed.state) + "]"
	}
	if f.verbose {
		formatted += fmt.Sprintf(" :%d", listed.line)
	}
	return formatted
}
