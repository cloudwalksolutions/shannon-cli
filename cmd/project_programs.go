package cmd

import (
	"cmp"
	"regexp"
	"slices"
	"strings"
)

type program struct {
	Name    string   `yaml:"name"`
	Command []string `yaml:"command,flow"`
	Cwd     string   `yaml:"cwd,omitempty"`
	Stop    []string `yaml:"stop,flow,omitempty"`
	Logs    []string `yaml:"logs,flow,omitempty"`
}

type programs struct {
	Servers []program `yaml:"servers,omitempty"`
	Jobs    []program `yaml:"jobs,omitempty"`
}

func (found programs) isEmpty() bool {
	return len(found.Servers)+len(found.Jobs) == 0
}

var programSources = []func(folder) programs{
	folder.listProcfilePrograms,
	folder.listComposePrograms,
	folder.listPackagePrograms,
}

var serverScripts = []string{"dev", "start"}

const buildScript = "build"

func (p project) findPrograms() programs {
	var found programs
	for _, each := range p.listFolders() {
		its := each.findPrograms()
		found.Servers = append(found.Servers, its.Servers...)
		found.Jobs = append(found.Jobs, its.Jobs...)
	}
	prefixDuplicateNames(found.Servers, found.Jobs)
	return found
}

func (f folder) findPrograms() programs {
	var found programs
	seen := map[string]bool{}
	for _, list := range programSources {
		listed := list(f)
		found.Servers = append(found.Servers, dropRepeatedNames(seen, listed.Servers)...)
		found.Jobs = append(found.Jobs, dropRepeatedNames(seen, listed.Jobs)...)
	}
	return found
}

var procfileProcess = regexp.MustCompile(`(?m)^([A-Za-z0-9_-]+):[ \t]*(\S.*)$`)

func (f folder) listProcfilePrograms() programs {
	var listed programs
	procfile := cmp.Or(f.readOrEmpty("Procfile.dev"), f.readOrEmpty("Procfile"))
	for _, process := range procfileProcess.FindAllStringSubmatch(procfile, -1) {
		command := []string{"sh", "-c", strings.TrimSpace(process[2])}
		listed.Servers = append(listed.Servers, f.prefixWithFolder(program{Name: process[1], Command: command}))
	}
	return listed
}

var composeFiles = []string{"compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"}

func (f folder) listComposePrograms() programs {
	if !slices.ContainsFunc(composeFiles, f.has) {
		return programs{}
	}
	services := f.prefixWithFolder(program{
		Name:    "compose",
		Command: []string{"docker", "compose", "up", "--detach"},
		Stop:    []string{"docker", "compose", "down"},
		Logs:    []string{"docker", "compose", "logs", "--follow", "--tail", "100"},
	})
	return programs{Servers: []program{services}}
}

func (f folder) listPackagePrograms() programs {
	node := nodePackage{f}
	runScript := func(script string) program {
		return f.prefixWithFolder(program{Name: script, Command: []string{node.detectManager(), "run", script}})
	}
	var listed programs
	if script := pickFirst(serverScripts, node.listScripts()); script != "" {
		listed.Servers = []program{runScript(script)}
	}
	if slices.Contains(node.listScripts(), buildScript) {
		listed.Jobs = []program{runScript(buildScript)}
	}
	return listed
}

func pickFirst(wanted, there []string) string {
	for _, each := range wanted {
		if slices.Contains(there, each) {
			return each
		}
	}
	return ""
}
