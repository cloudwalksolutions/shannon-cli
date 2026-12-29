// Package specs lists the suites and specs written in a project's test files,
// grouped by service and by layer.
//
// It holds the policy: which files are test files, which service and layer
// each belongs to, and how settings files override one another. Reading the
// files of one testing library is the work of a Plugin, and this package
// imports none of them.
package specs

import (
	"path"
	"strings"

	"gopkg.in/yaml.v3"
)

// File is one test file handed to a Reader.
type File struct {
	// Path is slash-separated and relative to the project root.
	Path   string
	Source []byte
	// Options holds the options of the framework entry that matched the file,
	// exactly as written in settings. Only the Reader gives them a meaning.
	Options yaml.Node
}

// NameSuite returns the file's name without its extension, for a Reader to
// name the suite of a file that declares none.
func (f File) NameSuite() string {
	return strings.TrimSuffix(path.Base(f.Path), path.Ext(f.Path))
}

// Reader reads the suites written in a test file without running it.
type Reader interface {
	// ReadSuites returns the suites written in the file, outermost first.
	// Suites returned together with an error are still listed, and the file
	// is reported as not fully read.
	ReadSuites(read File) ([]Suite, error)
}

// OptionsValidator is implemented by a Reader that takes options. A framework
// entry whose options it rejects is left out of the settings.
type OptionsValidator interface {
	ValidateOptions(options yaml.Node) error
}

// ExactSuite is one suite around an ExactSpec, as the runner reported it.
type ExactSuite struct {
	Name string
	Line int
	Tags []string
}

// ExactSpec is one spec reported by a testing library's own runner, with the
// name the runner resolved at run time.
type ExactSpec struct {
	// File is the path as the runner reported it: absolute, or relative to
	// the folder the runner ran in.
	File string
	// Suites lists the suites around the spec, outermost first. When empty,
	// the spec is listed under a suite named after its file.
	Suites []ExactSuite
	// NameWritten is the spec's name in the source when the runner reports a
	// different one, such as a parametrised case. Empty means the same name.
	NameWritten string
	// Spec carries what the runner reported. A Line of zero means the runner
	// gave none, and the spec is then matched to the source by name.
	Spec
}

// Lister parses what a runner printed when asked to list its specs.
type Lister interface {
	ParseListing(printed []byte) ([]ExactSpec, error)
}

// Plugin is what one testing library, or one parser shared by several
// libraries, adds to the listing.
type Plugin struct {
	// Name is how settings refer to the plugin: in a framework's reader and
	// exact.lister, and as its key under plugins.
	Name string
	// Reader is nil when the plugin only parses a runner's listing.
	Reader Reader
	// Lister is nil when the plugin has no exact mode.
	Lister Lister
	// OwnSettings is a pointer the plugin's section under plugins is decoded
	// into, once per settings file. It is nil when the plugin has no settings.
	OwnSettings any
	// Defaults is the YAML the plugin ships, in the shape of a settings file.
	Defaults []byte
}
