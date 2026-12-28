package cmd

import (
	"slices"
)

func (p project) findRunners() []program {
	var found []program
	for _, each := range p.listFolders() {
		found = append(found, each.findRunners()...)
	}
	prefixDuplicateNames(found)
	return found
}

func (f folder) findRunners() []program {
	listed := slices.Concat(f.listScriptRunners(), f.listMarkerFileRunners(), f.listDeclaredRunners())
	var found []program
	for _, each := range dropRepeatedNames(map[string]bool{}, listed) {
		found = append(found, f.prefixWithFolder(each))
	}
	return found
}

func (f folder) listScriptRunners() []program {
	node := nodePackage{f}
	var found []program
	for _, script := range node.listScripts() {
		if loadProjectSettings().RunnerScripts.MatchString(script) {
			found = append(found, program{Name: script, Command: []string{node.detectManager(), "run", script}})
		}
	}
	return found
}

func (f folder) listMarkerFileRunners() []program {
	var found []program
	for _, marked := range loadProjectSettings().MarkerRunners {
		if slices.ContainsFunc(marked.Files, f.has) {
			found = append(found, marked.Runner)
		}
	}
	return found
}

func (f folder) listDeclaredRunners() []program {
	var found []program
	for _, declared := range loadProjectSettings().DeclaredRunners {
		if declared.Pattern.MatchString(f.readOrEmpty(declared.File)) {
			found = append(found, declared.Runner)
		}
	}
	return found
}
