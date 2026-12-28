package cmd

import (
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
)

func listSpecs(args []string, env Env) error {
	listed, err := project(env.Project).parseSpecArguments(args)
	if err != nil {
		return err
	}
	suites, unread, err := project(env.Project).readSuites(listed, loadSpecSettings())
	if err != nil {
		return err
	}
	for _, each := range unread {
		fmt.Fprintf(env.Stderr, "Could not read %s: %v\n", each.file, each.err)
	}
	if len(suites) == 0 {
		return fmt.Errorf("found no specs in %s", listed)
	}
	fmt.Fprintln(env.Stdout, projectRoot)
	fmt.Fprintln(env.Stdout, indentStep+"unit")
	for _, each := range suites {
		for _, line := range each.format(indentStep + indentStep) {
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

type unreadFile struct {
	file string
	err  error
}

func (p project) readSuites(listed string, settings specSettings) ([]suite, []unreadFile, error) {
	var suites []suite
	var unread []unreadFile
	err := filepath.WalkDir(p.path(listed), func(file string, entry fs.DirEntry, err error) error {
		if err != nil || !settings.matchesName(file) {
			return err
		}
		read, err := settings.readSuites(file)
		if err != nil {
			unread = append(unread, unreadFile{file, err})
		}
		suites = append(suites, read...)
		return nil
	})
	return suites, unread, err
}

func (s specSettings) readSuites(file string) ([]suite, error) {
	source, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	read := specFile{path: file, source: source}
	reads, found := s.findFramework(read)
	if !found {
		return nil, nil
	}
	suites, err := reads.readSuites(read)
	return dropEmptySuites(suites), err
}
