package cmd

import (
	"fmt"
	"slices"
	"strings"
)

type layer struct {
	Name  string
	Files []glob
	Tags  []string
	files []suiteFile
}

func (l layer) matchesName(file string) bool {
	return slices.ContainsFunc(l.Files, func(pattern glob) bool { return pattern.matches(file) })
}

func (l layer) matchesTags(tags []string) bool {
	return slices.ContainsFunc(tags, func(tag string) bool { return slices.Contains(l.Tags, tag) })
}

const everyLayer = ""

func (s specSettings) checkLayer(name string) error {
	var known []string
	for _, each := range s.Layers {
		known = append(known, each.Name)
	}
	if name == everyLayer || slices.Contains(known, name) {
		return nil
	}
	return fmt.Errorf("there is no layer named %s: the layers are %s", name, strings.Join(known, ", "))
}

func (s specSettings) findLayer(file suiteFile, outermost suite) string {
	if tagged := slices.IndexFunc(s.Layers, func(each layer) bool { return each.matchesTags(outermost.tags) }); tagged >= 0 {
		return s.Layers[tagged].Name
	}
	if named := slices.IndexFunc(s.Layers, func(each layer) bool { return each.matchesName(file.path) }); named >= 0 {
		return s.Layers[named].Name
	}
	if file.framework.Layer != "" {
		return file.framework.Layer
	}
	return s.Layers[0].Name
}

func (s specSettings) groupByLayer(files []suiteFile) []layer {
	var grouped []layer
	for _, each := range s.Layers {
		for _, file := range files {
			file.suites = slices.DeleteFunc(slices.Clone(file.suites), func(outermost suite) bool {
				return s.findLayer(file, outermost) != each.Name
			})
			if len(file.suites) > 0 {
				each.files = append(each.files, file)
			}
		}
		if len(each.files) > 0 {
			grouped = append(grouped, each)
		}
	}
	return grouped
}

func (l layer) format(indent string) []string {
	lines := []string{indent + l.Name}
	for _, file := range l.files {
		for _, each := range file.suites {
			lines = append(lines, each.format(indent+indentStep)...)
		}
	}
	return lines
}
