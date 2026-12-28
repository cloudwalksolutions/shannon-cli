package cmd

import (
	"cmp"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"

	"github.com/odvcencio/gotreesitter"
	"github.com/odvcencio/gotreesitter/grammars/javascript"
	"github.com/odvcencio/gotreesitter/grammars/python"
	"github.com/odvcencio/gotreesitter/grammars/tsx"
	"github.com/odvcencio/gotreesitter/grammars/typescript"
)

var grammars = map[string]func() *gotreesitter.Language{
	"javascript": javascript.Language,
	"python":     python.Language,
	"typescript": typescript.Language,
	"tsx":        tsx.Language,
}

type treeSitterReader struct{}

func (treeSitterReader) readSuites(read specFile) ([]suite, error) {
	loadGrammar, isKnown := grammars[read.grammar]
	if !isKnown {
		return nil, fmt.Errorf("no grammar named %q", read.grammar)
	}
	grammar := loadGrammar()
	query, err := gotreesitter.NewQuery(read.query, grammar)
	if err != nil {
		return nil, err
	}
	tree, err := gotreesitter.NewParser(grammar).Parse(read.source)
	if err != nil {
		return nil, err
	}
	var found []capturedSpec
	matches := query.Exec(tree.RootNode(), grammar, read.source)
	for match, more := matches.NextMatch(); more; match, more = matches.NextMatch() {
		found = append(found, readCapturedSpec(match, read.source))
	}
	slices.SortFunc(found, func(one, other capturedSpec) int {
		return cmp.Or(cmp.Compare(one.start, other.start), cmp.Compare(other.state, one.state))
	})
	outermostSpecs, suites := nestCapturedSpecs(found, enforced)
	suites = append([]suite{{name: read.stem(), specs: outermostSpecs}}, suites...)
	if tree.RootNode().HasError() {
		return suites, errSyntax
	}
	return suites, nil
}

var errSyntax = errors.New("it has a syntax error, so some specs may be missing")

func (f specFile) stem() string {
	return strings.TrimSuffix(path.Base(f.path), path.Ext(f.path))
}

const (
	suiteCapture = "suite"
	specCapture  = "spec"
	nameCapture  = "name"
)

type capturedSpec struct {
	isSuite    bool
	name       string
	state      specState
	line       int
	start, end uint32
}

func readCapturedSpec(match gotreesitter.QueryMatch, source []byte) capturedSpec {
	var read capturedSpec
	for _, captured := range match.Captures {
		kind, state, _ := strings.Cut(captured.Name, ".")
		switch kind {
		case suiteCapture, specCapture:
			read.isSuite, read.state = kind == suiteCapture, specState(state)
			read.start, read.end = captured.Node.StartByte(), captured.Node.EndByte()
			read.line = int(captured.Node.StartPoint().Row) + 1
		case nameCapture:
			read.name = trimQuotes(captured.Node.Text(source))
		}
	}
	return read
}

const quoteMarks = "'\"`"

func trimQuotes(written string) string {
	if len(written) >= 2 && strings.ContainsRune(quoteMarks, rune(written[0])) && written[0] == written[len(written)-1] {
		return written[1 : len(written)-1]
	}
	return written
}

func nestCapturedSpecs(found []capturedSpec, inherited specState) (specs []spec, suites []suite) {
	for len(found) > 0 {
		first, inside := found[0], 1
		for inside < len(found) && found[inside].start < first.end {
			inside++
		}
		if first.state == enforced {
			first.state = inherited
		}
		if first.isSuite {
			nested := suite{name: first.name}
			nested.specs, nested.suites = nestCapturedSpecs(found[1:inside], first.state)
			suites = append(suites, nested)
		} else {
			specs = append(specs, spec{name: first.name, state: first.state, line: first.line})
		}
		found = found[inside:]
	}
	return specs, suites
}
