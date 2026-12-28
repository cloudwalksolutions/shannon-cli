package cmd

import "strings"

const pytestNameSeparator = "::"

type pytestCollection struct{}

func (pytestCollection) parseListing(printed []byte) ([]exactSpec, error) {
	var listed []exactSpec
	for line := range strings.Lines(string(printed)) {
		names := strings.Split(strings.TrimSpace(line), pytestNameSeparator)
		if len(names) < 2 {
			continue
		}
		converted := exactSpec{file: names[0], spec: spec{name: names[len(names)-1]}}
		for _, name := range names[1 : len(names)-1] {
			converted.suites = append(converted.suites, exactSuite{name: name})
		}
		listed = append(listed, converted)
	}
	return listed, nil
}
