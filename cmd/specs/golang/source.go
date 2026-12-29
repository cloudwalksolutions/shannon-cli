// Package golang parses Go test files for the plugins that read them.
package golang

import (
	"bytes"
	"go/ast"
	"go/parser"
	"go/token"
	"strconv"
)

// Source is one parsed Go file together with its text.
type Source struct {
	Positions *token.FileSet
	Parsed    *ast.File
	text      []byte
}

// ParseSource parses text as the Go file named file. On a syntax error it
// returns the error along with whatever could still be parsed.
func ParseSource(file string, text []byte) (Source, error) {
	source := Source{Positions: token.NewFileSet(), text: text}
	parsed, err := parser.ParseFile(source.Positions, file, text, 0)
	source.Parsed = parsed
	return source, err
}

// FindOffset returns the byte offset of position in the file's text.
func (s Source) FindOffset(position token.Pos) int {
	return s.Positions.PositionFor(position, false).Offset
}

// FindLine returns the one-based line that holds the byte at offset.
func (s Source) FindLine(offset int) int {
	return 1 + bytes.Count(s.text[:offset], []byte("\n"))
}

// FindLineOf returns the one-based line that written starts on.
func (s Source) FindLineOf(written ast.Node) int {
	return s.Positions.PositionFor(written.Pos(), false).Line
}

// Quote returns the text of written exactly as it appears in the file.
func (s Source) Quote(written ast.Node) string {
	return string(s.text[s.FindOffset(written.Pos()):s.FindOffset(written.End())])
}

// ReadName returns the value of written when it is a string literal, and its
// source text otherwise, so a name built at run time is shown as written.
func (s Source) ReadName(written ast.Expr) string {
	if literal, isLiteral := written.(*ast.BasicLit); isLiteral && literal.Kind == token.STRING {
		if text, err := strconv.Unquote(literal.Value); err == nil {
			return text
		}
	}
	return s.Quote(written)
}
