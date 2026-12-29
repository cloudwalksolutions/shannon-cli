package specs

import (
	"fmt"
	"slices"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/glob"
)

// Layer is one level of testing, such as unit or e2e, and the rules that
// place a suite in it. A tag decides before a file name does, and the first
// layer in settings order that claims a suite wins.
type Layer struct {
	Name string
	// Files places every suite of a matching file in the layer.
	Files glob.Patterns
	// Tags places an outermost suite carrying any of them in the layer.
	Tags []string
}

func (l Layer) matchesTags(tags []string) bool {
	return slices.ContainsFunc(tags, func(tag string) bool { return slices.Contains(l.Tags, tag) })
}

// EveryLayer is the Request.Layer that keeps all layers.
const EveryLayer = ""

// ValidateLayer returns an error naming the known layers unless name is one
// of them or EveryLayer.
func (s Settings) ValidateLayer(name string) error {
	var known []string
	for _, each := range s.Layers {
		known = append(known, each.Name)
	}
	if name == EveryLayer || slices.Contains(known, name) {
		return nil
	}
	return fmt.Errorf("there is no layer named %s: the layers are %s", name, strings.Join(known, ", "))
}

func (s Settings) findLayer(file SuiteFile, outermost Suite) string {
	if tagged := slices.IndexFunc(s.Layers, func(each Layer) bool { return each.matchesTags(outermost.Tags) }); tagged >= 0 {
		return s.Layers[tagged].Name
	}
	if named := slices.IndexFunc(s.Layers, func(each Layer) bool { return each.Files.MatchAny(file.Path) }); named >= 0 {
		return s.Layers[named].Name
	}
	if file.Framework.Layer != "" {
		return file.Framework.Layer
	}
	return s.Fallback
}

// ListedLayer is one layer of a service with the files that have suites in
// it. Each file holds only its suites of that layer.
type ListedLayer struct {
	Name  string
	Files []SuiteFile
}

func (s Settings) groupByLayer(files []SuiteFile) []ListedLayer {
	var grouped []ListedLayer
	for _, each := range s.Layers {
		listed := ListedLayer{Name: each.Name}
		for _, file := range files {
			file.Suites = slices.DeleteFunc(slices.Clone(file.Suites), func(outermost Suite) bool {
				return s.findLayer(file, outermost) != each.Name
			})
			if len(file.Suites) > 0 {
				listed.Files = append(listed.Files, file)
			}
		}
		if len(listed.Files) > 0 {
			grouped = append(grouped, listed)
		}
	}
	return grouped
}
