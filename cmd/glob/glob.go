package glob

import (
	"regexp"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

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

func (p *Pattern) UnmarshalYAML(written *yaml.Node) (err error) {
	typed := written.Value
	if !strings.Contains(typed, "/") {
		typed = anyFolder + typed
	}
	p.compiled, err = regexp.Compile("^" + syntax.Replace(regexp.QuoteMeta(typed)) + "$")
	return err
}

func (p Pattern) Matches(file string) bool {
	return p.compiled.MatchString(file)
}

type Patterns []Pattern

func (p Patterns) MatchAny(file string) bool {
	return slices.ContainsFunc(p, func(each Pattern) bool { return each.Matches(file) })
}
