package cmd

import "strings"

const (
	pytestNameSeparator = "::"
	pytestParameterMark = "["
)

type pytestCollection struct{}

func (pytestCollection) parseListing(printed []byte) ([]exactSpec, error) {
	var listed []exactSpec
	for line := range strings.Lines(string(printed)) {
		names := strings.Split(strings.TrimSpace(line), pytestNameSeparator)
		if len(names) < 2 {
			continue
		}
		name := names[len(names)-1]
		nameWritten, _, _ := strings.Cut(name, pytestParameterMark)
		converted := exactSpec{file: names[0], nameWritten: nameWritten, spec: spec{name: name}}
		for _, name := range names[1 : len(names)-1] {
			converted.suites = append(converted.suites, exactSuite{name: name})
		}
		listed = append(listed, converted)
	}
	return listed, nil
}
