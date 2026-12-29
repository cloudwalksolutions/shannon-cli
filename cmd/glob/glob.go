// Package glob matches slash-separated file paths against the glob patterns
// written in Shannon's settings files.
package glob

import (
	"regexp"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

// Pattern is one glob. In it, * matches within a folder, ** matches across
// folders, ? matches one character and {a,b} matches either alternative.
// A pattern with no slash matches in any folder.
type Pattern struct {
	compiled *regexp.Regexp
}

var syntax = strings.NewReplacer(
	`\*\*/`, `(?:.*/)?`,
	`\*\*`, `.*`,
	`\*`, `[^/]*`,
	`\?`, `[^/]`,
	`\{`, `(?:`,
	`\}`, `)`,
	`,`, `|`,
)

const anyFolder = "**/"

// UnmarshalYAML compiles the pattern as it is written in a settings file.
func (p *Pattern) UnmarshalYAML(written *yaml.Node) (err error) {
	typed := written.Value
	if !strings.Contains(typed, "/") {
		typed = anyFolder + typed
	}
	p.compiled, err = regexp.Compile("^" + syntax.Replace(regexp.QuoteMeta(typed)) + "$")
	return err
}

// Matches reports whether file, a slash-separated path, fits the pattern.
func (p Pattern) Matches(file string) bool {
	return p.compiled.MatchString(file)
}

// Patterns is the list of globs written in one settings entry.
type Patterns []Pattern

// MatchAny reports whether file fits at least one of the patterns.
func (p Patterns) MatchAny(file string) bool {
	return slices.ContainsFunc(p, func(each Pattern) bool { return each.Matches(file) })
}
