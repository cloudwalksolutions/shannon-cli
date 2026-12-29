package cmd

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
)

const (
	userSpecSettings    = "specs"
	projectSpecSettings = ".shannon/specs"
)

func listSpecs(args []string, env Env) error {
	asked, err := parseSpecRequest(args)
	if err != nil {
		return err
	}
	settings, problems := specs.LoadSettings(
		newSpecPlugins(),
		loadProjectSettings().Skipped,
		project(env.shannonHome().agentFolder()).readSpecSettings(userSpecSettings),
		project(env.Project).readSpecSettings(projectSpecSettings),
	)
	for _, problem := range problems {
		fmt.Fprintf(env.Stderr, "Settings: %v\n", problem)
	}
	if err := errors.Join(project(env.Project).validatePath(asked.Path), settings.ValidateLayer(asked.Layer)); err != nil {
		return err
	}
	listing := settings.ListSpecs(specs.Project(env.Project), asked.Request)
	for _, each := range listing.Unread {
		fmt.Fprintf(env.Stderr, "Could not read %s: %v\n", each.File, each.Err)
	}
	for _, problem := range listing.Problems {
		fmt.Fprintf(env.Stderr, "Exact: %v\n", problem)
	}
	if len(listing.Services) == 0 {
		return fmt.Errorf("found no %sspecs in %s", asked.describeLayer(), asked.Path)
	}
	for _, line := range asked.chooseFormat().formatServices(listing.Services) {
		fmt.Fprintln(env.Stdout, line)
	}
	return nil
}

func (p project) readSpecSettings(name string) specs.SettingsFile {
	file, _ := p.findSettingsFile(name)
	return specs.SettingsFile{Path: p.path(file), Written: []byte(p.readOrEmpty(file))}
}

type specRequest struct {
	specs.Request
	verbose bool
	json    bool
}

func (r specRequest) chooseFormat() servicesFormat {
	if r.json {
		return specsJSON{}
	}
	return specsFormat{r.verbose}
}

func (r specRequest) describeLayer() string {
	if r.Layer == specs.EveryLayer {
		return ""
	}
	return r.Layer + " "
}

func parseSpecRequest(args []string) (specRequest, error) {
	var asked specRequest
	flags := flag.NewFlagSet(args[0], flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&asked.Layer, "layer", "", "")
	flags.BoolVar(&asked.verbose, "verbose", false, "")
	flags.BoolVar(&asked.json, "json", false, "")
	flags.BoolVar(&asked.Exact, "exact", false, "")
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
	asked.Path = append(paths, projectRoot)[0]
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
