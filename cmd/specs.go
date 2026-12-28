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
	settings := loadSpecSettings()
	asked, err := parseSpecRequest(args)
	if err != nil {
		return err
	}
	if err := errors.Join(project(env.Project).checkListed(asked.listed), settings.checkLayer(asked.layer)); err != nil {
		return err
	}
	files, unread, err := project(env.Project).readSuiteFiles(asked.listed, settings)
	if err != nil {
		return err
	}
	for _, each := range unread {
		fmt.Fprintf(env.Stderr, "Could not read %s: %v\n", each.file, each.err)
	}
	var services []service
	for _, each := range project(env.Project).groupByService(files, settings.Manifests) {
		each.layers = asked.keepLayers(settings.groupByLayer(each.files))
		if len(each.layers) > 0 {
			services = append(services, each)
		}
	}
	if len(services) == 0 {
		return fmt.Errorf("found no %sspecs in %s", asked.describeLayer(), asked.listed)
	}
	for _, each := range services {
		for _, line := range (specsFormat{asked.verbose}).formatService(each) {
			fmt.Fprintln(env.Stdout, line)
		}
	}
	return nil
}

type specRequest struct {
	listed  string
	layer   string
	verbose bool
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

func (p project) checkListed(listed string) error {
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

func (p project) readSuiteFiles(listed string, settings specSettings) ([]suiteFile, []unreadFile, error) {
	var files []suiteFile
	var unread []unreadFile
	err := filepath.WalkDir(p.path(listed), func(walked string, entry fs.DirEntry, err error) error {
		file := p.locate(walked)
		if err != nil || !settings.matchesName(file) {
			return err
		}
		source, err := os.ReadFile(walked)
		if err != nil {
			unread = append(unread, unreadFile{file, err})
			return nil
		}
		read, err := settings.readSuiteFile(file, source)
		if err != nil {
			unread = append(unread, unreadFile{file, err})
		}
		if len(read.suites) > 0 {
			files = append(files, read)
		}
		return nil
	})
	return files, unread, err
}

func (p project) locate(walked string) string {
	located, _ := filepath.Rel(string(p), walked)
	return filepath.ToSlash(located)
}

func (s specSettings) readSuiteFile(file string, source []byte) (suiteFile, error) {
	read := specFile{path: file, source: source, grammar: s.Grammars[path.Ext(file)]}
	reads, found := s.findFramework(read)
	if !found {
		return suiteFile{}, nil
	}
	read.query = s.Queries[reads.Query]
	suites, err := reads.readSuites(read)
	return suiteFile{path: file, framework: reads, suites: dropEmptySuites(suites)}, err
}
