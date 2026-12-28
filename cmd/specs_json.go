package cmd

import "encoding/json"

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
	Name  string    `json:"name"`
	Line  int       `json:"line,omitempty"`
	State specState `json:"state,omitempty"`
	Tags  []string  `json:"tags,omitempty"`
}

type specsJSON struct{}

func (specsJSON) formatServices(listed []service) []string {
	services := []jsonService{}
	for _, each := range listed {
		converted := jsonService{Service: each.folder}
		for _, layer := range each.layers {
			converted.Layers = append(converted.Layers, jsonLayer{layer.Name, convertFilesToJSON(layer.files)})
		}
		services = append(services, converted)
	}
	encoded, _ := json.MarshalIndent(services, "", "  ")
	return []string{string(encoded)}
}

func convertFilesToJSON(files []suiteFile) []jsonFile {
	var converted []jsonFile
	for _, each := range files {
		converted = append(converted, jsonFile{each.path, each.framework.Name, convertSuitesToJSON(each.suites)})
	}
	return converted
}

func convertSuitesToJSON(suites []suite) []jsonSuite {
	var converted []jsonSuite
	for _, each := range suites {
		specs := []jsonSpec{}
		for _, listed := range each.specs {
			specs = append(specs, jsonSpec{listed.name, listed.line, listed.state, listed.tags})
		}
		converted = append(converted, jsonSuite{each.name, each.line, each.tags, specs, convertSuitesToJSON(each.suites)})
	}
	return converted
}
