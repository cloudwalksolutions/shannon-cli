package cmd

import (
	"cmp"
	"os"
	"path"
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

var toolsThatSayWhatRuns = []func(runnablePart) programs{
	runnablePart.listWhatItsProcfileRuns,
	runnablePart.listWhatItsComposeFileRuns,
	runnablePart.listWhatItsPackageRuns,
}

var (
	scriptsThatServe                 = []string{"dev", "start"}
	foldersOfWhatWasInstalledOrBuilt = []string{"node_modules", "vendor", "dist", "build", "target"}
)

const (
	theProjectItself   = "."
	foldersDownItLooks = 2
	builds             = "build"
)

func (p project) findPrograms() programs {
	var found programs
	for _, folder := range p.listFoldersToLookIn() {
		its := runnablePart{project(p.path(folder)), folder}.listProgramsItsToolsName()
		found.Servers = append(found.Servers, its.Servers...)
		found.Jobs = append(found.Jobs, its.Jobs...)
	}
	found.nameByPathWhereNamesClash()
	return found
}

func (found programs) nameByPathWhereNamesClash() {
	timesUsed := map[string]int{}
	for _, each := range slices.Concat(found.Servers, found.Jobs) {
		timesUsed[each.Name]++
	}
	for _, listed := range [][]program{found.Servers, found.Jobs} {
		for at, each := range listed {
			if timesUsed[each.Name] > 1 {
				listed[at].Name = each.Cwd + strings.TrimPrefix(each.Name, path.Base(each.Cwd))
			}
		}
	}
}

func (p project) listFoldersToLookIn() []string {
	return append([]string{theProjectItself}, p.listFoldersUnder(theProjectItself, foldersDownItLooks)...)
}

func (p project) listFoldersUnder(folder string, levels int) []string {
	if levels == 0 {
		return nil
	}
	var folders []string
	held, _ := os.ReadDir(p.path(folder))
	for _, each := range held {
		if each.IsDir() && !isNotTheProjectsOwn(each.Name()) {
			inside := path.Join(folder, each.Name())
			folders = append(append(folders, inside), p.listFoldersUnder(inside, levels-1)...)
		}
	}
	return folders
}

func isNotTheProjectsOwn(folder string) bool {
	return strings.HasPrefix(folder, ".") || slices.Contains(foldersOfWhatWasInstalledOrBuilt, folder)
}

type runnablePart struct {
	project
	folder string
}

func (r runnablePart) listProgramsItsToolsName() programs {
	var its programs
	named := map[string]bool{}
	isNamedAlready := func(each program) bool {
		was := named[each.Name]
		named[each.Name] = true
		return was
	}
	for _, listWhatItRuns := range toolsThatSayWhatRuns {
		said := listWhatItRuns(r)
		its.Servers = append(its.Servers, slices.DeleteFunc(said.Servers, isNamedAlready)...)
		its.Jobs = append(its.Jobs, slices.DeleteFunc(said.Jobs, isNamedAlready)...)
	}
	return its
}

var processInAProcfile = regexp.MustCompile(`(?m)^([A-Za-z0-9_-]+):[ \t]*(\S.*)$`)

func (r runnablePart) listWhatItsProcfileRuns() programs {
	var said programs
	procfile := cmp.Or(r.readWhatItCan("Procfile.dev"), r.readWhatItCan("Procfile"))
	for _, declared := range processInAProcfile.FindAllStringSubmatch(procfile, -1) {
		said.Servers = append(said.Servers, r.buildProgram(declared[1], "sh", "-c", strings.TrimSpace(declared[2])))
	}
	return said
}

var composeFiles = []string{"compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"}

func (r runnablePart) listWhatItsComposeFileRuns() programs {
	if !slices.ContainsFunc(composeFiles, r.has) {
		return programs{}
	}
	services := r.buildProgram("compose", "docker", "compose", "up", "--detach")
	services.Stop = []string{"docker", "compose", "down"}
	services.Logs = []string{"docker", "compose", "logs", "--follow", "--tail", "100"}
	return programs{Servers: []program{services}}
}

func (r runnablePart) listWhatItsPackageRuns() programs {
	node := nodePackage{r.project}
	var said programs
	if script := pickFirst(scriptsThatServe, node.scripts()); script != "" {
		said.Servers = []program{r.buildProgram(script, node.manager(), "run", script)}
	}
	if slices.Contains(node.scripts(), builds) {
		said.Jobs = []program{r.buildProgram(builds, node.manager(), "run", builds)}
	}
	return said
}

func pickFirst(wanted, there []string) string {
	for _, each := range wanted {
		if slices.Contains(there, each) {
			return each
		}
	}
	return ""
}

func (r runnablePart) buildProgram(what string, command ...string) program {
	if r.folder == theProjectItself {
		return program{Name: what, Command: command}
	}
	return program{Name: path.Base(r.folder) + " " + what, Command: command, Cwd: r.folder}
}
