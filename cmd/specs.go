package cmd

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

func listSpecs(args []string, env Env) error {
	asked, err := parseSpecRequest(args)
	if err != nil {
		return err
	}
	loaded := env.loadSpecSettings()
	for _, problem := range loaded.problems {
		fmt.Fprintf(env.Stderr, "Settings: %v\n", problem)
	}
	settings := loaded.specSettings
	if err := errors.Join(project(env.Project).validatePath(asked.listed), settings.validateLayer(asked.layer)); err != nil {
		return err
	}
	reading := project(env.Project).readSuiteFiles(asked.listed, settings)
	for _, each := range reading.unread {
		fmt.Fprintf(env.Stderr, "Could not read %s: %v\n", each.file, each.err)
	}
	var services []service
	for _, each := range project(env.Project).groupByService(reading.files, settings.Manifests) {
		if asked.exact {
			var problems []error
			each.files, problems = each.askRunnersForSpecs(project(env.Project))
			for _, problem := range problems {
				fmt.Fprintf(env.Stderr, "Exact: %v\n", problem)
			}
		}
		each.layers = asked.keepLayers(settings.groupByLayer(each.files))
		if len(each.layers) > 0 {
			services = append(services, each)
		}
	}
	if len(services) == 0 {
		return fmt.Errorf("found no %sspecs in %s", asked.describeLayer(), asked.listed)
	}
	for _, line := range asked.chooseFormat().formatServices(services) {
		fmt.Fprintln(env.Stdout, line)
	}
	return nil
}

type specRequest struct {
	listed  string
	layer   string
	verbose bool
	json    bool
	exact   bool
}

func (r specRequest) chooseFormat() servicesFormat {
	if r.json {
		return specsJSON{}
	}
	return specsFormat{r.verbose}
}

func (r specRequest) keepLayers(layers []layer) []layer {
	return slices.DeleteFunc(layers, func(each layer) bool {
		return r.layer != everyLayer && r.layer != each.Name
	})
}

func (r specRequest) describeLayer() string {
	if r.layer == everyLayer {
		return ""
	}
	return r.layer + " "
}

func parseSpecRequest(args []string) (specRequest, error) {
	var asked specRequest
	flags := flag.NewFlagSet(args[0], flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&asked.layer, "layer", "", "")
	flags.BoolVar(&asked.verbose, "verbose", false, "")
	flags.BoolVar(&asked.json, "json", false, "")
	flags.BoolVar(&asked.exact, "exact", false, "")
	var paths []string
	for unparsed := args[1:]; len(unparsed) > 0; unparsed = flags.Args()[1:] {
		if err := flags.Parse(unparsed); err != nil {
			return asked, err
		}
		if flags.NArg() == 0 {
			break
		}
		paths = append(paths, flags.Arg(0))
	}
	if len(paths) > 1 {
		return asked, fmt.Errorf("shannon %s takes one path: %s", args[0], strings.Join(paths, " "))
	}
	asked.listed = append(paths, projectRoot)[0]
	return asked, nil
}

func (p project) validatePath(listed string) error {
	if !filepath.IsLocal(listed) {
		return fmt.Errorf("cannot list the specs in %s: it is outside the project", listed)
	}
	if _, err := os.Stat(p.path(listed)); err != nil {
		return fmt.Errorf("cannot list the specs in %s: %w", listed, err)
	}
	return nil
}

type suiteFile struct {
	path      string
	framework framework
	suites    []suite
}

type unreadFile struct {
	file string
	err  error
}

type suiteReading struct {
	files  []suiteFile
	unread []unreadFile
}

func (r *suiteReading) add(read suiteFile, err error) {
	if err != nil {
		r.unread = append(r.unread, unreadFile{read.path, err})
	}
	if len(read.suites) > 0 {
		r.files = append(r.files, read)
	}
}

func (p project) readSuiteFiles(listed string, settings specSettings) suiteReading {
	var reading suiteReading
	start := p.path(listed)
	_ = filepath.WalkDir(start, func(walked string, entry fs.DirEntry, err error) error {
		file := p.relativize(walked)
		switch {
		case err != nil:
			reading.add(suiteFile{path: file}, err)
			return fs.SkipDir
		case entry.IsDir() && walked != start && settings.skipsFolder(file):
			return fs.SkipDir
		case !entry.IsDir() && settings.matchesName(file):
			reading.add(settings.readSuiteFile(file, walked))
		}
		return nil
	})
	return reading
}

func (p project) relativize(walked string) string {
	located, _ := filepath.Rel(string(p), walked)
	return filepath.ToSlash(located)
}

func (s specSettings) readSource(walked string) ([]byte, error) {
	described, err := os.Stat(walked)
	if err != nil {
		return nil, err
	}
	if described.Size() > s.LargestFile {
		return nil, fmt.Errorf("it is larger than %d bytes", s.LargestFile)
	}
	return os.ReadFile(walked)
}

func (s specSettings) readSuiteFile(file, walked string) (suiteFile, error) {
	source, err := s.readSource(walked)
	if err != nil {
		return suiteFile{path: file}, err
	}
	read := specFile{path: file, source: source, grammar: s.Grammars[path.Ext(file)]}
	reads, found := s.findFramework(read)
	if !found {
		return suiteFile{}, nil
	}
	read.query = s.Queries[reads.Query]
	suites, err := reads.readSuites(read)
	return suiteFile{path: file, framework: reads, suites: dropEmptySuites(suites)}, err
}
