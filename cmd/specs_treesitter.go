package cmd

import (
	"cmp"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"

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

func validateQuery(written string) (err error) {
	for _, loadGrammar := range grammars {
		if _, err = gotreesitter.NewQuery(written, loadGrammar()); err == nil {
			return nil
		}
	}
	return fmt.Errorf("no grammar can read its query: %w", err)
}

type treeSitterReader struct {
	Grammars map[string]string
	Queries  map[string]string
}

type treeSitterOptions struct {
	Query string
}

func readTreeSitterOptions(options yaml.Node) (asked treeSitterOptions, err error) {
	if !options.IsZero() {
		err = options.Decode(&asked)
	}
	return asked, err
}

func (t *treeSitterReader) validateOptions(options yaml.Node) error {
	asked, err := readTreeSitterOptions(options)
	if err != nil || asked.Query == "" {
		return err
	}
	written, isKnown := t.Queries[asked.Query]
	if !isKnown {
		return fmt.Errorf("there is no query named %q", asked.Query)
	}
	return validateQuery(written)
}

func (t *treeSitterReader) readSuites(read specFile) ([]suite, error) {
	asked, _ := readTreeSitterOptions(read.options)
	parsed, err := t.parseWithGrammar(read)
	if err != nil {
		return nil, err
	}
	captured, err := parsed.captureSpecs(t.Queries[asked.Query])
	if err != nil {
		return nil, err
	}
	outermostSpecs, suites := nestCapturedSpecs(mergeCapturedSpecs(captured), enforced)
	suites = append([]suite{{name: read.nameFileSuite(), specs: outermostSpecs}}, suites...)
	return suites, parsed.findSyntaxError()
}

type parsedSource struct {
	grammar *gotreesitter.Language
	tree    *gotreesitter.Tree
	source  []byte
}

func (t *treeSitterReader) parseWithGrammar(read specFile) (parsedSource, error) {
	named := t.Grammars[path.Ext(read.path)]
	loadGrammar, isKnown := grammars[named]
	if !isKnown {
		return parsedSource{}, fmt.Errorf("no grammar named %q", named)
	}
	grammar := loadGrammar()
	tree, err := gotreesitter.NewParser(grammar).Parse(read.source)
	return parsedSource{grammar, tree, read.source}, err
}

var errSyntax = errors.New("it has a syntax error, so some specs may be missing")

func (p parsedSource) findSyntaxError() error {
	if p.tree.RootNode().HasError() {
		return errSyntax
	}
	return nil
}

func (p parsedSource) captureSpecs(written string) ([]capturedSpec, error) {
	query, err := gotreesitter.NewQuery(written, p.grammar)
	if err != nil {
		return nil, err
	}
	var captured []capturedSpec
	matches := query.Exec(p.tree.RootNode(), p.grammar, p.source)
	for match, more := matches.NextMatch(); more; match, more = matches.NextMatch() {
		captured = append(captured, readCapturedSpec(match, p.source))
	}
	return captured, nil
}

const (
	suiteCapture = "suite"
	specCapture  = "spec"
	nameCapture  = "name"
	tagCapture   = "tag"
)

type capturedSpec struct {
	isSuite    bool
	name       string
	state      specState
	line       int
	start, end uint32
	tags       []string
	tagStart   uint32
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
		case tagCapture:
			read.tags, read.tagStart = []string{captured.Node.Text(source)}, captured.Node.StartByte()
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

func mergeCapturedSpecs(captured []capturedSpec) []capturedSpec {
	slices.SortFunc(captured, func(one, other capturedSpec) int {
		return cmp.Or(
			cmp.Compare(one.start, other.start),
			cmp.Compare(other.state, one.state),
			cmp.Compare(one.tagStart, other.tagStart),
		)
	})
	var merged []capturedSpec
	for _, each := range captured {
		last := len(merged) - 1
		if last < 0 || merged[last].start != each.start {
			merged = append(merged, each)
			continue
		}
		merged[last].tags = append(merged[last].tags, each.tags...)
	}
	return merged
}

func nestCapturedSpecs(captured []capturedSpec, inherited specState) (specs []spec, suites []suite) {
	for len(captured) > 0 {
		first, inside := captured[0], 1
		for inside < len(captured) && captured[inside].start < first.end {
			inside++
		}
		if first.state == enforced {
			first.state = inherited
		}
		if first.isSuite {
			nested := suite{name: first.name, line: first.line, tags: first.tags}
			nested.specs, nested.suites = nestCapturedSpecs(captured[1:inside], first.state)
			suites = append(suites, nested)
		} else {
			specs = append(specs, spec{name: first.name, state: first.state, line: first.line, tags: first.tags})
		}
		captured = captured[inside:]
	}
	return specs, suites
}
