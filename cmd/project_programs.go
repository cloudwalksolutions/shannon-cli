package cmd

import (
	"cmp"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

type program struct {
	Name    string   `yaml:"name"`
	Command []string `yaml:"command,flow"`
	Cwd     string   `yaml:"cwd,omitempty"`
	Stop    []string `yaml:"stop,flow,omitempty"`
}

type programs struct {
	Servers []program `yaml:"servers,omitempty"`
	Jobs    []program `yaml:"jobs,omitempty"`
}

var (
	makeTarget       = regexp.MustCompile(`(?m)^([A-Za-z0-9][\w.-]*):(?:[^=]|$)`)
	targetsThatServe = []string{"watch", "run", "dev", "start"}
	targetsThatEnd   = []string{"migrate", "seed", "install", "build", "image"}
	scriptsThatServe = []string{"dev", "start"}
)

const (
	theProjectItself = "."
	bringsUp         = "up"
	bringsDown       = "down"
	builds           = "build"
)

func (p project) programs() programs {
	var found programs
	for _, folder := range p.foldersThatRun() {
		part := runnablePart{p, folder}
		found.Servers = append(found.Servers, part.servers()...)
		found.Jobs = append(found.Jobs, part.jobs()...)
	}
	return found
}

func (p project) foldersThatRun() []string {
	folders := []string{theProjectItself}
	parts, _ := os.ReadDir(p.path("src"))
	for _, part := range parts {
		if part.IsDir() {
			folders = append(folders, "src/"+part.Name())
		}
	}
	return folders
}

type runnablePart struct {
	of     project
	folder string
}

func (r runnablePart) servers() []program {
	targets, node := r.targets(), r.node()
	var found []program
	if serving := pickFirst(targetsThatServe, targets); serving != "" {
		found = append(found, r.program(r.nameOfItsServer(serving), "make", serving))
	} else if script := pickFirst(scriptsThatServe, node.scripts()); script != "" {
		found = append(found, r.program(r.nameOfItsServer(script), node.manager(), "run", script))
	}
	for _, target := range targets {
		brought, isOne := strings.CutSuffix(target, bringsUp)
		if isOne && endsOnAWord(brought) && slices.Contains(targets, brought+bringsDown) {
			server := r.program(r.nameOf(cmp.Or(strings.TrimSuffix(brought, "-"), bringsUp)), "make", target)
			server.Stop = []string{"make", brought + bringsDown}
			found = append(found, server)
		}
	}
	return found
}

func (r runnablePart) jobs() []program {
	targets, node := r.targets(), r.node()
	var found []program
	for _, target := range targetsThatEnd {
		if slices.Contains(targets, target) {
			found = append(found, r.program(r.nameOf(target), "make", target))
		}
	}
	if !slices.Contains(targets, builds) && slices.Contains(node.scripts(), builds) {
		found = append(found, r.program(r.nameOf(builds), node.manager(), "run", builds))
	}
	return found
}

func endsOnAWord(beforeUp string) bool {
	return beforeUp == "" || strings.HasSuffix(beforeUp, "-")
}

func pickFirst(wanted, there []string) string {
	for _, each := range wanted {
		if slices.Contains(there, each) {
			return each
		}
	}
	return ""
}

func (r runnablePart) targets() []string {
	var targets []string
	for _, declared := range makeTarget.FindAllStringSubmatch(r.of.readWhatItCan(filepath.Join(r.folder, "Makefile")), -1) {
		targets = append(targets, declared[1])
	}
	return targets
}

func (r runnablePart) node() nodePackage {
	return nodePackage{project(r.of.path(r.folder))}
}

func (r runnablePart) nameOfItsServer(startedBy string) string {
	if r.folder == theProjectItself {
		return startedBy
	}
	return filepath.Base(r.folder)
}

func (r runnablePart) nameOf(what string) string {
	if r.folder == theProjectItself {
		return what
	}
	return filepath.Base(r.folder) + " " + what
}

func (r runnablePart) program(name string, command ...string) program {
	if r.folder == theProjectItself {
		return program{Name: name, Command: command}
	}
	return program{Name: name, Command: command, Cwd: r.folder}
}
