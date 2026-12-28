package cmd

import (
	"encoding/json"
	"strings"
)

const vitestSuiteSeparator = " > "

type vitestList struct{}

func (vitestList) parseListing(printed []byte) ([]exactSpec, error) {
	var tests []struct {
		Name     string
		File     string
		Location struct{ Line int }
	}
	if err := json.Unmarshal(printed, &tests); err != nil {
		return nil, err
	}
	var listed []exactSpec
	for _, each := range tests {
		names := strings.Split(each.Name, vitestSuiteSeparator)
		converted := exactSpec{file: each.File, spec: spec{name: names[len(names)-1], line: each.Location.Line}}
		for _, name := range names[:len(names)-1] {
			converted.suites = append(converted.suites, exactSuite{name: name})
		}
		listed = append(listed, converted)
	}
	return listed, nil
}
