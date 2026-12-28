package cmd

import (
	"regexp"
	"strings"

	"gopkg.in/yaml.v3"
)

type glob struct {
	pattern *regexp.Regexp
}

var globSyntax = strings.NewReplacer(
	`\*\*/`, `(?:.*/)?`,
	`\*\*`, `.*`,
	`\*`, `[^/]*`,
	`\?`, `[^/]`,
	`\{`, `(?:`,
	`\}`, `)`,
	`,`, `|`,
)

const anyFolder = "**/"

func compileGlob(written string) (glob, error) {
	if !strings.Contains(written, "/") {
		written = anyFolder + written
	}
	pattern, err := regexp.Compile("^" + globSyntax.Replace(regexp.QuoteMeta(written)) + "$")
	return glob{pattern}, err
}

func (g *glob) UnmarshalYAML(written *yaml.Node) (err error) {
	*g, err = compileGlob(written.Value)
	return err
}

func (g glob) matches(file string) bool {
	return g.pattern.MatchString(file)
}
