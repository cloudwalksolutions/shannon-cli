// Package treesitter is the plugin that reads test files with a tree-sitter
// grammar and a query, both chosen in settings. It ships Cypress, Jest and
// Mocha as settings alone, and other plugins read through it the same way.
//
// A query marks what it finds with captures: @suite and @spec around a whole
// suite or spec, @name on its name and @tag on each tag. A state is written
// as a suffix, as in @spec.skipped.
package treesitter

import (
	"cmp"
	_ "embed"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
	"github.com/odvcencio/gotreesitter"
	"github.com/odvcencio/gotreesitter/grammars/javascript"
	"github.com/odvcencio/gotreesitter/grammars/python"
	"github.com/odvcencio/gotreesitter/grammars/tsx"
	"github.com/odvcencio/gotreesitter/grammars/typescript"
	"gopkg.in/yaml.v3"
)

//go:embed defaults.yaml
var defaults []byte

// NewPlugin returns the plugin named treesitter. Its own settings map file
// extensions to grammars and names to queries, and a framework picks a query
// by name with its query option.
func NewPlugin() specs.Plugin {
	created := &reader{}
	return specs.Plugin{Name: "treesitter", Reader: created, OwnSettings: created, Defaults: defaults}
}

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

type reader struct {
	Grammars map[string]string
	Queries  map[string]string
}

type options struct {
	Query string
}

func readOptions(written yaml.Node) (asked options, err error) {
	if !written.IsZero() {
		err = written.Decode(&asked)
	}
	return asked, err
}

func (r *reader) ValidateOptions(written yaml.Node) error {
	asked, err := readOptions(written)
	if err != nil || asked.Query == "" {
		return err
	}
	query, isKnown := r.Queries[asked.Query]
	if !isKnown {
		return fmt.Errorf("there is no query named %q", asked.Query)
	}
	return validateQuery(query)
}

func (r *reader) ReadSuites(read specs.File) ([]specs.Suite, error) {
	asked, _ := readOptions(read.Options)
	parsed, err := r.parseWithGrammar(read)
	if err != nil {
		return nil, err
	}
	captured, err := parsed.captureSpecs(r.Queries[asked.Query])
	if err != nil {
		return nil, err
	}
	outermostSpecs, suites := nestCapturedSpecs(mergeCapturedSpecs(captured), specs.Enforced)
	suites = append([]specs.Suite{{Name: read.NameSuite(), Specs: outermostSpecs}}, suites...)
	return suites, parsed.findSyntaxError()
}

type parsedSource struct {
	grammar *gotreesitter.Language
	tree    *gotreesitter.Tree
	source  []byte
}

func (r *reader) parseWithGrammar(read specs.File) (parsedSource, error) {
	named := r.Grammars[path.Ext(read.Path)]
	loadGrammar, isKnown := grammars[named]
	if !isKnown {
		return parsedSource{}, fmt.Errorf("no grammar named %q", named)
	}
	grammar := loadGrammar()
	tree, err := gotreesitter.NewParser(grammar).Parse(read.Source)
	return parsedSource{grammar, tree, read.Source}, err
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
	state      specs.State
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
			read.isSuite, read.state = kind == suiteCapture, specs.State(state)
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

func nestCapturedSpecs(captured []capturedSpec, inherited specs.State) (listed []specs.Spec, suites []specs.Suite) {
	for len(captured) > 0 {
		first, inside := captured[0], 1
		for inside < len(captured) && captured[inside].start < first.end {
			inside++
		}
		if first.state == specs.Enforced {
			first.state = inherited
		}
		if first.isSuite {
			nested := specs.Suite{Name: first.name, Line: first.line, Tags: first.tags}
			nested.Specs, nested.Suites = nestCapturedSpecs(captured[1:inside], first.state)
			suites = append(suites, nested)
		} else {
			listed = append(listed, specs.Spec{Name: first.name, State: first.state, Line: first.line, Tags: first.tags})
		}
		captured = captured[inside:]
	}
	return listed, suites
}
