package cmd

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"strings"

	"github.com/onsi/ginkgo/v2/ginkgo/outline"
)

type ginkgoNode struct {
	Name    string
	Text    string
	Start   int
	Spec    bool
	Pending bool
	Nodes   []ginkgoNode
}

func (n ginkgoNode) state() specState {
	if n.Pending {
		return pending
	}
	return enforced
}

type ginkgoFile struct {
	source       []byte
	positions    *token.FileSet
	parsed       *ast.File
	computedText map[int]string
}

type ginkgoReader struct{}

func (ginkgoReader) readSuites(read specFile) ([]suite, error) {
	var err error
	file := ginkgoFile{source: read.source, positions: token.NewFileSet(), computedText: map[int]string{}}
	if file.parsed, err = parser.ParseFile(file.positions, read.path, read.source, 0); err != nil {
		return nil, err
	}
	nodes, err := file.outline()
	if err != nil {
		return nil, err
	}
	ast.Inspect(file.parsed, file.recordComputedText)
	return file.toSuite(ginkgoNode{Nodes: nodes}).suites, nil
}

func (f ginkgoFile) outline() ([]ginkgoNode, error) {
	outlined, err := outline.FromASTFile(f.positions, f.parsed)
	if err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(outlined)
	if err != nil {
		return nil, err
	}
	var nodes []ginkgoNode
	return nodes, json.Unmarshal(encoded, &nodes)
}

func (f ginkgoFile) offset(position token.Pos) int {
	return f.positions.PositionFor(position, false).Offset
}

func (f ginkgoFile) recordComputedText(node ast.Node) bool {
	call, isCall := node.(*ast.CallExpr)
	if !isCall || len(call.Args) == 0 {
		return true
	}
	if _, isLiteral := call.Args[0].(*ast.BasicLit); !isLiteral {
		f.computedText[f.offset(call.Pos())] = string(f.source[f.offset(call.Args[0].Pos()):f.offset(call.Args[0].End())])
	}
	return true
}

func (f ginkgoFile) title(n ginkgoNode) string {
	text := n.Text
	if computed, isComputed := f.computedText[n.Start]; isComputed {
		text = computed
	}
	if strings.HasSuffix(n.Name, "When") {
		return "when " + text
	}
	return text
}

func (f ginkgoFile) toSuite(n ginkgoNode) suite {
	converted := suite{name: f.title(n)}
	for _, child := range n.Nodes {
		if child.Spec {
			converted.specs = append(converted.specs, spec{name: f.title(child), state: child.state()})
			continue
		}
		if nested := f.toSuite(child); nested.countSpecs() > 0 {
			converted.suites = append(converted.suites, nested)
		}
	}
	return converted
}
