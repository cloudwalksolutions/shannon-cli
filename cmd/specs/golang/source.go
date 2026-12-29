package golang

import (
	"bytes"
	"go/ast"
	"go/parser"
	"go/token"
	"strconv"
)

type Source struct {
	Positions *token.FileSet
	Parsed    *ast.File
	text      []byte
}

func ParseSource(file string, text []byte) (Source, error) {
	source := Source{Positions: token.NewFileSet(), text: text}
	parsed, err := parser.ParseFile(source.Positions, file, text, 0)
	source.Parsed = parsed
	return source, err
}

func (s Source) FindOffset(position token.Pos) int {
	return s.Positions.PositionFor(position, false).Offset
}

func (s Source) FindLine(offset int) int {
	return 1 + bytes.Count(s.text[:offset], []byte("\n"))
}

func (s Source) FindLineOf(written ast.Node) int {
	return s.Positions.PositionFor(written.Pos(), false).Line
}

func (s Source) Quote(written ast.Node) string {
	return string(s.text[s.FindOffset(written.Pos()):s.FindOffset(written.End())])
}

func (s Source) ReadName(written ast.Expr) string {
	if literal, isLiteral := written.(*ast.BasicLit); isLiteral && literal.Kind == token.STRING {
		if text, err := strconv.Unquote(literal.Value); err == nil {
			return text
		}
	}
	return s.Quote(written)
}
