package golang

import (
	"go/build/constraint"
	"strings"
)

// ListBuildTags returns the build tags a Go file asks for in its go:build
// line, leaving out the ones it asks to be absent.
func ListBuildTags(text []byte) []string {
	for line := range strings.Lines(string(text)) {
		if written, err := constraint.Parse(strings.TrimSpace(line)); err == nil {
			return listTagsAskedFor(written)
		}
	}
	return nil
}

func listTagsAskedFor(written constraint.Expr) []string {
	switch written := written.(type) {
	case *constraint.TagExpr:
		return []string{written.Tag}
	case *constraint.AndExpr:
		return append(listTagsAskedFor(written.X), listTagsAskedFor(written.Y)...)
	case *constraint.OrExpr:
		return append(listTagsAskedFor(written.X), listTagsAskedFor(written.Y)...)
	}
	return nil
}
