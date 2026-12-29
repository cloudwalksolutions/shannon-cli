package specs

import (
	"bytes"
	"cmp"
	_ "embed"
	"fmt"
	"slices"

	"github.com/cloudwalksolutions/shannon-cli/cmd/glob"
	"gopkg.in/yaml.v3"
)

//go:embed defaults.yaml
var defaults []byte

// Framework is one settings entry saying which files belong to a testing
// library and which plugin reads them. A file is read by the first entry
// that matches it.
type Framework struct {
	Name string
	// Reader names the plugin whose Reader reads the files.
	Reader string
	// Options is passed unread to the Reader with every file.
	Options yaml.Node
	Files   glob.Patterns
	// Contains is text a file must hold to match, for telling apart
	// libraries that share file names. Empty matches every file.
	Contains string
	// Layer is where the entry's suites go when no Layer claims them.
	Layer  string
	Exact  ExactListing
	reader Reader
	lister Lister
}

func (f Framework) matches(read File) bool {
	return f.Files.MatchAny(read.Path) && bytes.Contains(read.Source, []byte(f.Contains))
}

func (f Framework) readSuites(read File) ([]Suite, error) {
	read.Options = f.Options
	return f.reader.ReadSuites(read)
}

// Settings is everything that decides what a listing holds. Its exported
// fields are the shape of a settings file; build one with LoadSettings.
type Settings struct {
	// PluginSettings holds each plugin's own section, keyed by plugin name.
	PluginSettings map[string]yaml.Node `yaml:"plugins"`
	// Skipped names the folders that are never walked.
	Skipped glob.Patterns
	// LargestFile is the size in bytes above which a file is not read.
	LargestFile int64 `yaml:"largestFile"`
	// Manifests names the files whose presence makes a folder a service.
	Manifests []string
	// Fallback is the layer of a suite that nothing else places.
	Fallback   string `yaml:"fallbackLayer"`
	Layers     []Layer
	Frameworks []Framework
	plugins    []Plugin
}

// SettingsFile is one settings file as read from disk. Written may be JSON,
// and an empty Written changes nothing.
type SettingsFile struct {
	Path    string
	Written []byte
}

// LoadSettings layers the settings shipped by this package and by each
// plugin, then the given files in order, each overriding what came before.
// A framework or layer replaces the earlier one of the same name, a list
// replaces the earlier list, and a plugin's own settings merge key by key.
// Among shipped frameworks, those of an earlier plugin match first.
//
// It always returns usable settings. A file that cannot be read as settings
// and a framework naming an unknown reader or lister, or carrying options its
// reader rejects, are left out and returned as problems.
func LoadSettings(plugins []Plugin, skipped glob.Patterns, own ...SettingsFile) (loaded Settings, problems []error) {
	loaded.plugins = plugins
	_ = loaded.overrideWithYAML(defaults)
	for _, each := range slices.Backward(plugins) {
		_ = loaded.overrideWithYAML(each.Defaults)
	}
	loaded.Skipped = skipped
	for _, each := range own {
		if err := loaded.overrideWithYAML(each.Written); err != nil {
			problems = append(problems, fmt.Errorf("left out the settings in %s: %w", each.Path, err))
		}
	}
	return loaded, append(problems, loaded.dropUnusableFrameworks()...)
}

func (s *Settings) dropUnusableFrameworks() (problems []error) {
	var usable []Framework
	for _, each := range s.Frameworks {
		resolved, err := s.resolveFramework(each)
		if err != nil {
			problems = append(problems, fmt.Errorf("left out the framework %s: %w", each.Name, err))
			continue
		}
		usable = append(usable, resolved)
	}
	s.Frameworks = usable
	return problems
}

func (s Settings) findPlugin(name string) Plugin {
	at := slices.IndexFunc(s.plugins, func(each Plugin) bool { return each.Name == name })
	if at < 0 {
		return Plugin{}
	}
	return s.plugins[at]
}

func (s Settings) resolveFramework(written Framework) (Framework, error) {
	if written.reader = s.findPlugin(written.Reader).Reader; written.reader == nil {
		return written, fmt.Errorf("there is no reader named %q", written.Reader)
	}
	if written.lister = s.findPlugin(written.Exact.Lister).Lister; written.lister == nil && len(written.Exact.Command) > 0 {
		return written, fmt.Errorf("there is no lister named %q", written.Exact.Lister)
	}
	if validates, takesOptions := written.reader.(OptionsValidator); takesOptions {
		return written, validates.ValidateOptions(written.Options)
	}
	return written, nil
}

func (s *Settings) overrideWithYAML(written []byte) error {
	var own Settings
	if err := yaml.Unmarshal(written, &own); err != nil {
		return err
	}
	*s = s.overrideWith(own)
	for _, each := range s.plugins {
		if written, isSet := own.PluginSettings[each.Name]; isSet && each.OwnSettings != nil {
			if err := written.Decode(each.OwnSettings); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s Settings) overrideWith(own Settings) Settings {
	s.Frameworks = overrideNamed(s.Frameworks, own.Frameworks, func(each Framework) string { return each.Name })
	s.Layers = overrideNamed(s.Layers, own.Layers, func(each Layer) string { return each.Name })
	s.Skipped = overrideList(s.Skipped, own.Skipped)
	s.Manifests = overrideList(s.Manifests, own.Manifests)
	s.LargestFile = cmp.Or(own.LargestFile, s.LargestFile)
	s.Fallback = cmp.Or(own.Fallback, s.Fallback)
	return s
}

func overrideList[list ~[]entry, entry any](shipped, own list) list {
	if len(own) > 0 {
		return own
	}
	return shipped
}

func overrideNamed[entry any](shipped, own []entry, name func(entry) string) []entry {
	isReplaced := func(earlier entry) bool {
		return slices.ContainsFunc(own, func(each entry) bool { return name(each) == name(earlier) })
	}
	return slices.Concat(own, slices.DeleteFunc(slices.Clone(shipped), isReplaced))
}

func (s Settings) readsFileNamed(file string) bool {
	return slices.ContainsFunc(s.Frameworks, func(each Framework) bool { return each.Files.MatchAny(file) })
}

func (s Settings) findFramework(read File) (Framework, bool) {
	at := slices.IndexFunc(s.Frameworks, func(each Framework) bool { return each.matches(read) })
	if at < 0 {
		return Framework{}, false
	}
	return s.Frameworks[at], true
}
