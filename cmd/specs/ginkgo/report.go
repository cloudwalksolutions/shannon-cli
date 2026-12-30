package ginkgo

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/golang"
)

type location struct {
	FileName   string
	LineNumber int
}

type specReport struct {
	ContainerHierarchyTexts     []string
	ContainerHierarchyLocations []location
	ContainerHierarchyLabels    [][]string
	LeafNodeType                string
	LeafNodeLocation            location
	LeafNodeLabels              []string
	LeafNodeText                string
	State                       specs.State
}

const specNode = "It"

var statesReported = []specs.State{specs.Pending, specs.Skipped}

type report struct{}

func (report) ListArguments(files []specs.File) []string {
	var tags []string
	for _, each := range files {
		tags = append(tags, golang.ListBuildTags(each.Source)...)
	}
	if len(tags) == 0 {
		return nil
	}
	slices.Sort(tags)
	return []string{"-tags=" + strings.Join(slices.Compact(tags), ",")}
}

func (report) ParseListing(printed []byte) ([]specs.ExactSpec, error) {
	var suitesRun []struct{ SpecReports []specReport }
	if err := json.Unmarshal(printed, &suitesRun); err != nil {
		return nil, err
	}
	var listed []specs.ExactSpec
	for _, run := range suitesRun {
		for _, reported := range run.SpecReports {
			if reported.LeafNodeType == specNode {
				listed = append(listed, reported.convertToExactSpec())
			}
		}
	}
	return listed, nil
}

func (r specReport) convertToExactSpec() specs.ExactSpec {
	converted := specs.ExactSpec{File: r.LeafNodeLocation.FileName, Spec: specs.Spec{
		Name: r.LeafNodeText,
		Line: r.LeafNodeLocation.LineNumber,
		Tags: r.LeafNodeLabels,
	}}
	if slices.Contains(statesReported, r.State) {
		converted.State = r.State
	}
	for at, text := range r.ContainerHierarchyTexts {
		converted.Suites = append(converted.Suites, specs.ExactSuite{
			Name: text,
			Line: r.ContainerHierarchyLocations[at].LineNumber,
			Tags: r.ContainerHierarchyLabels[at],
		})
	}
	return converted
}
