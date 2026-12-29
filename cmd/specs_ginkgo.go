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
	Focused bool
	Labels  []string
	Nodes   []ginkgoNode
}

func (n ginkgoNode) findState() specState {
	if n.Pending {
		return pending
	}
	if n.Focused {
		return focused
	}
	return enforced
}

type ginkgoFile struct {
	goSource
	computedText map[int]string
}

type ginkgoReader struct{}

func (ginkgoReader) readSuites(read specFile) ([]suite, error) {
	file := ginkgoFile{goSource{read.source, token.NewFileSet()}, map[int]string{}}
	parsed, err := parser.ParseFile(file.positions, read.path, read.source, 0)
	if err != nil {
		return nil, err
	}
	outlined, err := outline.FromASTFile(file.positions, parsed)
	if err != nil {
		return nil, err
	}
	var nodes []ginkgoNode
	encoded, _ := json.Marshal(outlined)
	_ = json.Unmarshal(encoded, &nodes)
	ast.Inspect(parsed, file.recordComputedText)
	return file.convertToSuite(ginkgoNode{Nodes: nodes}).suites, nil
}

func (f ginkgoFile) recordComputedText(node ast.Node) bool {
	call, isCall := node.(*ast.CallExpr)
	if !isCall || len(call.Args) == 0 {
		return true
	}
	if _, isLiteral := call.Args[0].(*ast.BasicLit); !isLiteral {
		f.computedText[f.findOffset(call.Pos())] = f.quote(call.Args[0])
	}
	return true
}

func (f ginkgoFile) wordTitle(n ginkgoNode) string {
	text := n.Text
	if computed, isComputed := f.computedText[n.Start]; isComputed {
		text = computed
	}
	if strings.HasSuffix(n.Name, "When") {
		return "when " + text
	}
	return text
}

func (f ginkgoFile) convertToSuite(n ginkgoNode) suite {
	converted := suite{name: f.wordTitle(n), line: f.findLine(n.Start), tags: n.Labels}
	for _, child := range n.Nodes {
		if child.Spec {
			converted.specs = append(converted.specs, spec{name: f.wordTitle(child), state: child.findState(), line: f.findLine(child.Start), tags: child.Labels})
			continue
		}
		converted.suites = append(converted.suites, f.convertToSuite(child))
	}
	return converted
}
