// Package specs lists the suites and specs written in a project's test files,
// grouped by service and by layer. Each testing library is read by a Plugin.
package specs

import (
	"path"
	"strings"

	"gopkg.in/yaml.v3"
)

// File is one test file handed to a Reader.
type File struct {
	Path   string
	Source []byte
	// Options is the matching framework's options as written in settings.
	Options yaml.Node
}

// NameSuite names the suite of a file that declares none, after the file.
func (f File) NameSuite() string {
	return strings.TrimSuffix(path.Base(f.Path), path.Ext(f.Path))
}

// Reader reads the suites written in a test file without running it.
type Reader interface {
	ReadSuites(read File) ([]Suite, error)
}

// OptionsValidator is a Reader that takes options and can reject them.
type OptionsValidator interface {
	ValidateOptions(options yaml.Node) error
}

// ExactSuite is one suite around an ExactSpec, as the runner reported it.
type ExactSuite struct {
	Name string
	Line int
	Tags []string
}

// ExactSpec is one spec as a testing library's own runner reported it.
type ExactSpec struct {
	File   string
	Suites []ExactSuite
	// NameWritten is the name in the source when the runner reports another.
	NameWritten string
	Spec
}

// Lister parses what a runner printed when asked to list its specs.
type Lister interface {
	ParseListing(printed []byte) ([]ExactSpec, error)
}

// ArgumentLister is a Lister whose runner needs arguments drawn from the
// files it is asked about, such as build tags.
type ArgumentLister interface {
	ListArguments(files []File) []string
}

// Plugin is what one testing library, or a parser several share, adds.
type Plugin struct {
	// Name is how settings refer to the plugin.
	Name string
	// Reader is nil when the plugin only parses a runner's listing.
	Reader Reader
	// Lister is nil when the plugin has no exact mode.
	Lister Lister
	// OwnSettings is a pointer that the plugin's settings are decoded into.
	OwnSettings any
	// Defaults is the settings file the plugin ships.
	Defaults []byte
}
