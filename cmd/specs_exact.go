package cmd

import (
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

type exactListing struct {
	Command   []string
	PerFolder bool `yaml:"perFolder"`
	Format    string
}

type listingCommand struct {
	framework framework
	folder    string
	files     []string
}

func (s service) planListingCommands() []listingCommand {
	var commands []listingCommand
	for _, file := range s.files {
		if len(file.framework.Exact.Command) == 0 {
			continue
		}
		folder := s.folder
		if file.framework.Exact.PerFolder {
			folder = path.Dir(file.path)
		}
		at := slices.IndexFunc(commands, func(each listingCommand) bool {
			return each.framework.Name == file.framework.Name && each.folder == folder
		})
		if at < 0 {
			at, commands = len(commands), append(commands, listingCommand{framework: file.framework, folder: folder})
		}
		commands[at].files = append(commands[at].files, file.path)
	}
	return commands
}

const reportPlaceholder = "{report}"

func (c listingCommand) run(p project) ([]byte, error) {
	report := filepath.Join(os.TempDir(), fmt.Sprintf("shannon-specs-%d.json", os.Getpid()))
	defer func() { _ = os.Remove(report) }()
	written := strings.Join(c.framework.Exact.Command, "\n")
	typed := strings.Split(strings.ReplaceAll(written, reportPlaceholder, report), "\n")
	started := exec.Command(typed[0], typed[1:]...)
	started.Dir = p.path(c.folder)
	printed, err := started.Output()
	if err != nil {
		return nil, err
	}
	if strings.Contains(written, reportPlaceholder) {
		return os.ReadFile(report)
	}
	return printed, nil
}

type exactSuite struct {
	name string
	line int
	tags []string
}

type exactSpec struct {
	file   string
	suites []exactSuite
	spec
}

type exactFormat interface {
	parseListing(printed []byte) ([]exactSpec, error)
}

var exactFormats = map[string]exactFormat{
	"ginkgo-report":  ginkgoReport{},
	"vitest-list":    vitestList{},
	"pytest-collect": pytestCollection{},
}

func (c listingCommand) listSpecsByFile(p project) (map[string][]exactSpec, error) {
	printed, err := c.run(p)
	if err != nil {
		return nil, err
	}
	listed, err := exactFormats[c.framework.Exact.Format].parseListing(printed)
	byFile := map[string][]exactSpec{}
	for _, each := range listed {
		if file, isAskedFor := c.findFileReportedAs(each.file); isAskedFor {
			byFile[file] = append(byFile[file], each)
		}
	}
	return byFile, err
}

func (c listingCommand) findFileReportedAs(reported string) (file string, isAskedFor bool) {
	reported = filepath.ToSlash(reported)
	at := slices.IndexFunc(c.files, func(each string) bool {
		return each == path.Join(c.folder, reported) || strings.HasSuffix(reported, "/"+each)
	})
	if at < 0 {
		return "", false
	}
	return c.files[at], true
}

func (s service) askRunnersForSpecs(p project) (files []suiteFile, problems []error) {
	files = slices.Clone(s.files)
	for _, command := range s.planListingCommands() {
		listed, err := command.listSpecsByFile(p)
		if err != nil {
			problems = append(problems, fmt.Errorf("could not ask %s for its specs in %s, so they are listed as written: %w", command.framework.Name, command.folder, err))
			continue
		}
		for at, file := range files {
			if inFile := listed[file.path]; len(inFile) > 0 {
				files[at].suites = file.nestExactSpecs(inFile)
			}
		}
	}
	return files, problems
}

func (f suiteFile) nestExactSpecs(listed []exactSpec) []suite {
	written := listWrittenSpecs(f.suites)
	var outermost suite
	for _, each := range listed {
		if len(each.suites) == 0 {
			each.suites = []exactSuite{{name: specFile{path: f.path}.nameFileSuite()}}
		}
		outermost.nestSpec(each.suites, each.completeFrom(written))
	}
	return outermost.suites
}

type writtenSpec struct {
	inside []string
	spec
}

func listWrittenSpecs(suites []suite, inside ...string) []writtenSpec {
	var written []writtenSpec
	for _, each := range suites {
		within := append(slices.Clone(inside), each.name)
		for _, listed := range each.specs {
			written = append(written, writtenSpec{within, listed})
		}
		written = append(written, listWrittenSpecs(each.suites, within...)...)
	}
	return written
}

const generated specState = "each"

const parameterMark = "["

func (e exactSpec) isWrittenAs(written writtenSpec) bool {
	if e.line > 0 {
		return written.line == e.line
	}
	var inside []string
	for _, each := range e.suites {
		inside = append(inside, each.name)
	}
	nameWritten, _, _ := strings.Cut(e.name, parameterMark)
	return written.name == nameWritten && slices.Equal(written.inside, inside)
}

func (e exactSpec) completeFrom(written []writtenSpec) spec {
	at := slices.IndexFunc(written, e.isWrittenAs)
	if at < 0 {
		return e.spec
	}
	completed := e.spec
	completed.line = written[at].line
	if completed.state == enforced && written[at].state != generated {
		completed.state = written[at].state
	}
	if len(completed.tags) == 0 {
		completed.tags = written[at].tags
	}
	return completed
}

func (s *suite) nestSpec(inside []exactSuite, listed spec) {
	if len(inside) == 0 {
		s.specs = append(s.specs, listed)
		return
	}
	at := slices.IndexFunc(s.suites, func(each suite) bool { return each.name == inside[0].name })
	if at < 0 {
		at, s.suites = len(s.suites), append(s.suites, suite{name: inside[0].name, line: inside[0].line, tags: inside[0].tags})
	}
	s.suites[at].nestSpec(inside[1:], listed)
}
