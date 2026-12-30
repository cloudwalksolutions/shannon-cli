package specs

import (
	"bytes"
	"cmp"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

// ExactListing says how to ask a framework's own runner to list its specs.
type ExactListing struct {
	// Command may hold {report}, the file the runner writes its listing to.
	Command []string
	// PerFolder runs the command in each test folder, not once per service.
	PerFolder bool `yaml:"perFolder"`
	// Lister names the plugin whose Lister parses the listing.
	Lister string
}

type listingCommand struct {
	framework Framework
	folder    string
	files     []string
}

func (s Service) planListingCommands() []listingCommand {
	var commands []listingCommand
	for _, file := range s.Files {
		if len(file.Framework.Exact.Command) == 0 {
			continue
		}
		folder := s.Folder
		if file.Framework.Exact.PerFolder {
			folder = path.Dir(file.Path)
		}
		at := slices.IndexFunc(commands, func(each listingCommand) bool {
			return each.framework.Name == file.Framework.Name && each.folder == folder
		})
		if at < 0 {
			at, commands = len(commands), append(commands, listingCommand{framework: file.Framework, folder: folder})
		}
		commands[at].files = append(commands[at].files, file.Path)
	}
	return commands
}

func (c listingCommand) listFileArguments(in Project) []string {
	lists, needsArguments := c.framework.lister.(ArgumentLister)
	if !needsArguments {
		return nil
	}
	var files []File
	for _, each := range c.files {
		source, _ := os.ReadFile(in.path(each))
		files = append(files, File{Path: each, Source: source})
	}
	return lists.ListArguments(files)
}

const reportPlaceholder = "{report}"

func (c listingCommand) run(in Project) ([]byte, error) {
	report := filepath.Join(os.TempDir(), fmt.Sprintf("shannon-specs-%d.json", os.Getpid()))
	defer func() { _ = os.Remove(report) }()
	written := strings.Join(c.framework.Exact.Command, "\n")
	typed := strings.Split(strings.ReplaceAll(written, reportPlaceholder, report), "\n")
	typed = append(typed, c.listFileArguments(in)...)
	started := exec.Command(typed[0], typed[1:]...)
	started.Dir = in.path(c.folder)
	printed, err := started.Output()
	var failed *exec.ExitError
	if errors.As(err, &failed) && len(bytes.TrimSpace(failed.Stderr)) > 0 {
		return nil, fmt.Errorf("%w: %s", err, bytes.TrimSpace(failed.Stderr))
	}
	if err != nil {
		return nil, err
	}
	if strings.Contains(written, reportPlaceholder) {
		return os.ReadFile(report)
	}
	return printed, nil
}

func (c listingCommand) listSpecsByFile(in Project) (map[string][]ExactSpec, error) {
	printed, err := c.run(in)
	if err != nil {
		return nil, err
	}
	listed, err := c.framework.lister.ParseListing(printed)
	byFile := map[string][]ExactSpec{}
	for _, each := range listed {
		if file, isAskedFor := c.findFileReportedAs(each.File); isAskedFor {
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

func (s Service) askRunnersForSpecs(in Project) (files []SuiteFile, problems []error) {
	files = slices.Clone(s.Files)
	for _, command := range s.planListingCommands() {
		listed, err := command.listSpecsByFile(in)
		if err != nil {
			problems = append(problems, fmt.Errorf("could not ask %s for its specs in %s, so they are listed as written: %w", command.framework.Name, command.folder, err))
			continue
		}
		for at, file := range files {
			if inFile := listed[file.Path]; len(inFile) > 0 {
				files[at].Suites = file.nestExactSpecs(inFile)
			}
		}
	}
	return files, problems
}

func (f SuiteFile) nestExactSpecs(listed []ExactSpec) []Suite {
	written := listWrittenSpecs(f.Suites)
	var outermost Suite
	for _, each := range listed {
		if len(each.Suites) == 0 {
			each.Suites = []ExactSuite{{Name: File{Path: f.Path}.NameSuite()}}
		}
		outermost.nestSpec(each.Suites, each.completeFrom(written))
	}
	return outermost.Suites
}

type writtenSpec struct {
	inside []string
	Spec
}

func listWrittenSpecs(suites []Suite, inside ...string) []writtenSpec {
	var written []writtenSpec
	for _, each := range suites {
		within := append(slices.Clone(inside), each.Name)
		for _, listed := range each.Specs {
			written = append(written, writtenSpec{within, listed})
		}
		written = append(written, listWrittenSpecs(each.Suites, within...)...)
	}
	return written
}

func (e ExactSpec) isWrittenAs(written writtenSpec) bool {
	if e.Line > 0 {
		return written.Line == e.Line
	}
	var inside []string
	for _, each := range e.Suites {
		inside = append(inside, each.Name)
	}
	return written.Name == cmp.Or(e.NameWritten, e.Name) && slices.Equal(written.inside, inside)
}

func (e ExactSpec) completeFrom(written []writtenSpec) Spec {
	at := slices.IndexFunc(written, e.isWrittenAs)
	if at < 0 {
		return e.Spec
	}
	completed := e.Spec
	completed.Line = written[at].Line
	if completed.State == Enforced && written[at].State != Generated {
		completed.State = written[at].State
	}
	if len(completed.Tags) == 0 {
		completed.Tags = written[at].Tags
	}
	return completed
}

func (s *Suite) nestSpec(inside []ExactSuite, listed Spec) {
	if len(inside) == 0 {
		s.Specs = append(s.Specs, listed)
		return
	}
	at := slices.IndexFunc(s.Suites, func(each Suite) bool { return each.Name == inside[0].Name })
	if at < 0 {
		at, s.Suites = len(s.Suites), append(s.Suites, Suite{Name: inside[0].Name, Line: inside[0].Line, Tags: inside[0].Tags})
	}
	s.Suites[at].nestSpec(inside[1:], listed)
}
