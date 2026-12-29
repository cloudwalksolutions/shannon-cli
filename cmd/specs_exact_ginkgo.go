package cmd

import (
	"encoding/json"
	"slices"
)

type ginkgoLocation struct {
	FileName   string
	LineNumber int
}

type ginkgoSpecReport struct {
	ContainerHierarchyTexts     []string
	ContainerHierarchyLocations []ginkgoLocation
	ContainerHierarchyLabels    [][]string
	LeafNodeType                string
	LeafNodeLocation            ginkgoLocation
	LeafNodeLabels              []string
	LeafNodeText                string
	State                       specState
}

const ginkgoSpecNode = "It"

var statesGinkgoReports = []specState{pending, skipped}

type ginkgoReport struct{}

func (ginkgoReport) parseListing(printed []byte) ([]exactSpec, error) {
	var suitesRun []struct{ SpecReports []ginkgoSpecReport }
	if err := json.Unmarshal(printed, &suitesRun); err != nil {
		return nil, err
	}
	var listed []exactSpec
	for _, run := range suitesRun {
		for _, reported := range run.SpecReports {
			if reported.LeafNodeType == ginkgoSpecNode {
				listed = append(listed, reported.convertToExactSpec())
			}
		}
	}
	return listed, nil
}

func (r ginkgoSpecReport) convertToExactSpec() exactSpec {
	converted := exactSpec{file: r.LeafNodeLocation.FileName, spec: spec{
		name: r.LeafNodeText,
		line: r.LeafNodeLocation.LineNumber,
		tags: r.LeafNodeLabels,
	}}
	if slices.Contains(statesGinkgoReports, r.State) {
		converted.state = r.State
	}
	for at, text := range r.ContainerHierarchyTexts {
		converted.suites = append(converted.suites, exactSuite{
			name: text,
			line: r.ContainerHierarchyLocations[at].LineNumber,
			tags: r.ContainerHierarchyLabels[at],
		})
	}
	return converted
}
