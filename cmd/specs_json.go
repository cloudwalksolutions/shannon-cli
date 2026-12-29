package cmd

import (
	"encoding/json"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
)

type jsonService struct {
	Service string      `json:"service"`
	Layers  []jsonLayer `json:"layers"`
}

type jsonLayer struct {
	Layer string     `json:"layer"`
	Files []jsonFile `json:"files"`
}

type jsonFile struct {
	File      string      `json:"file"`
	Framework string      `json:"framework"`
	Suites    []jsonSuite `json:"suites"`
}

type jsonSuite struct {
	Name   string      `json:"name"`
	Line   int         `json:"line,omitempty"`
	Tags   []string    `json:"tags,omitempty"`
	Specs  []jsonSpec  `json:"specs,omitempty"`
	Suites []jsonSuite `json:"suites,omitempty"`
}

type jsonSpec struct {
	Name  string      `json:"name"`
	Line  int         `json:"line,omitempty"`
	State specs.State `json:"state,omitempty"`
	Tags  []string    `json:"tags,omitempty"`
}

type specsJSON struct{}

func (specsJSON) formatServices(listed []specs.Service) []string {
	services := []jsonService{}
	for _, each := range listed {
		converted := jsonService{Service: each.Folder}
		for _, layer := range each.Layers {
			converted.Layers = append(converted.Layers, jsonLayer{layer.Name, convertFilesToJSON(layer.Files)})
		}
		services = append(services, converted)
	}
	encoded, _ := json.MarshalIndent(services, "", "  ")
	return []string{string(encoded)}
}

func convertFilesToJSON(files []specs.SuiteFile) []jsonFile {
	var converted []jsonFile
	for _, each := range files {
		converted = append(converted, jsonFile{each.Path, each.Framework.Name, convertSuitesToJSON(each.Suites)})
	}
	return converted
}

func convertSuitesToJSON(suites []specs.Suite) []jsonSuite {
	var converted []jsonSuite
	for _, each := range suites {
		listed := []jsonSpec{}
		for _, written := range each.Specs {
			listed = append(listed, jsonSpec{written.Name, written.Line, written.State, written.Tags})
		}
		converted = append(converted, jsonSuite{each.Name, each.Line, each.Tags, listed, convertSuitesToJSON(each.Suites)})
	}
	return converted
}
