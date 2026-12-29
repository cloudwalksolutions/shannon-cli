// Package ginkgo is the plugin for Go specs written with Ginkgo.
package ginkgo

import (
	_ "embed"
	"encoding/json"
	"go/ast"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/golang"
	"github.com/onsi/ginkgo/v2/ginkgo/outline"
)

//go:embed defaults.yaml
var defaults []byte

// NewPlugin returns the plugin named ginkgo. Its reader lists the containers
// and specs Ginkgo's own outline finds in a file, and its lister parses the
// JSON report of a Ginkgo dry run.
func NewPlugin() specs.Plugin {
	return specs.Plugin{Name: "ginkgo", Reader: reader{}, Lister: report{}, Defaults: defaults}
}

type node struct {
	Name    string
	Text    string
	Start   int
	Spec    bool
	Pending bool
	Focused bool
	Labels  []string
	Nodes   []node
}

func (n node) findState() specs.State {
	if n.Pending {
		return specs.Pending
	}
	if n.Focused {
		return specs.Focused
	}
	return specs.Enforced
}

type file struct {
	golang.Source
	computedText map[int]string
}

type reader struct{}

func (reader) ReadSuites(read specs.File) ([]specs.Suite, error) {
	source, err := golang.ParseSource(read.Path, read.Source)
	if err != nil {
		return nil, err
	}
	outlined, err := outline.FromASTFile(source.Positions, source.Parsed)
	if err != nil {
		return nil, err
	}
	var nodes []node
	encoded, _ := json.Marshal(outlined)
	_ = json.Unmarshal(encoded, &nodes)
	parsed := file{source, map[int]string{}}
	ast.Inspect(source.Parsed, parsed.recordComputedText)
	return parsed.convertToSuite(node{Nodes: nodes}).Suites, nil
}

func (f file) recordComputedText(inspected ast.Node) bool {
	call, isCall := inspected.(*ast.CallExpr)
	if !isCall || len(call.Args) == 0 {
		return true
	}
	if _, isLiteral := call.Args[0].(*ast.BasicLit); !isLiteral {
		f.computedText[f.FindOffset(call.Pos())] = f.Quote(call.Args[0])
	}
	return true
}

func (f file) wordTitle(n node) string {
	text := n.Text
	if computed, isComputed := f.computedText[n.Start]; isComputed {
		text = computed
	}
	if strings.HasSuffix(n.Name, "When") {
		return "when " + text
	}
	return text
}

func (f file) convertToSuite(n node) specs.Suite {
	converted := specs.Suite{Name: f.wordTitle(n), Line: f.FindLine(n.Start), Tags: n.Labels}
	for _, child := range n.Nodes {
		if child.Spec {
			converted.Specs = append(converted.Specs, specs.Spec{Name: f.wordTitle(child), State: child.findState(), Line: f.FindLine(child.Start), Tags: child.Labels})
			continue
		}
		converted.Suites = append(converted.Suites, f.convertToSuite(child))
	}
	return converted
}
