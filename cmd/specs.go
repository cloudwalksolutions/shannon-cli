package cmd

import (
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
)

func listSpecs(args []string, env Env) error {
	listed, err := project(env.Project).parseSpecArguments(args)
	if err != nil {
		return err
	}
	settings := loadSpecSettings()
	files, unread, err := project(env.Project).readSuiteFiles(listed, settings)
	if err != nil {
		return err
	}
	for _, each := range unread {
		fmt.Fprintf(env.Stderr, "Could not read %s: %v\n", each.file, each.err)
	}
	if len(files) == 0 {
		return fmt.Errorf("found no specs in %s", listed)
	}
	fmt.Fprintln(env.Stdout, projectRoot)
	for _, each := range settings.groupByLayer(files) {
		for _, line := range each.format(indentStep) {
			fmt.Fprintln(env.Stdout, line)
		}
	}
	return nil
}

func (p project) parseSpecArguments(args []string) (listed string, err error) {
	flags := flag.NewFlagSet(args[0], flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	if err := flags.Parse(args[1:]); err != nil {
		return "", err
	}
	listed = projectRoot
	if flags.NArg() > 0 {
		listed = flags.Arg(0)
	}
	if !filepath.IsLocal(listed) {
		return "", fmt.Errorf("cannot list the specs in %s: it is outside the project", listed)
	}
	if _, err := os.Stat(p.path(listed)); err != nil {
		return "", fmt.Errorf("cannot list the specs in %s: %w", listed, err)
	}
	return listed, nil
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
