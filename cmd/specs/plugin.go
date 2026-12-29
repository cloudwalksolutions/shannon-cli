package specs

import (
	"path"
	"strings"

	"gopkg.in/yaml.v3"
)

type File struct {
	Path    string
	Source  []byte
	Options yaml.Node
}

func (f File) NameSuite() string {
	return strings.TrimSuffix(path.Base(f.Path), path.Ext(f.Path))
}

type Reader interface {
	ReadSuites(read File) ([]Suite, error)
}

type OptionsValidator interface {
	ValidateOptions(options yaml.Node) error
}

type ExactSuite struct {
	Name string
	Line int
	Tags []string
}

type ExactSpec struct {
	File        string
	Suites      []ExactSuite
	NameWritten string
	Spec
}

type Lister interface {
	ParseListing(printed []byte) ([]ExactSpec, error)
}

type Plugin struct {
	Name        string
	Reader      Reader
	Lister      Lister
	OwnSettings any
	Defaults    []byte
}
