package cmd

import (
	"os"
	"path"
	"slices"
	"strings"
)

const (
	projectRoot    = "."
	maxFolderDepth = 2
)

var skippedFolders = []string{"node_modules", "vendor", "dist", "build", "target"}

type folder struct {
	project project
	path    string
}

func (p project) listFolders() []folder {
	return append([]folder{{p, projectRoot}}, p.listSubfolders(projectRoot, maxFolderDepth)...)
}

func (p project) listSubfolders(parent string, depth int) []folder {
	if depth == 0 {
		return nil
	}
	var folders []folder
	entries, _ := os.ReadDir(p.path(parent))
	for _, entry := range entries {
		if entry.IsDir() && !isSkippedFolder(entry.Name()) {
			child := path.Join(parent, entry.Name())
			folders = append(append(folders, folder{p, child}), p.listSubfolders(child, depth-1)...)
		}
	}
	return folders
}

func isSkippedFolder(name string) bool {
	return strings.HasPrefix(name, ".") || slices.Contains(skippedFolders, name)
}

func (f folder) has(pattern string) bool {
	return f.project.has(path.Join(f.path, pattern))
}

func (f folder) readOrEmpty(file string) string {
	return f.project.readOrEmpty(path.Join(f.path, file))
}

func (f folder) prefixWithFolder(listed program) program {
	if f.path == projectRoot {
		return listed
	}
	listed.Name = path.Base(f.path) + " " + listed.Name
	listed.Cwd = f.path
	return listed
}

func prefixDuplicateNames(lists ...[]program) {
	timesUsed := map[string]int{}
	for _, each := range slices.Concat(lists...) {
		timesUsed[each.Name]++
	}
	for _, listed := range lists {
		for at, each := range listed {
			if timesUsed[each.Name] > 1 {
				listed[at].Name = each.Cwd + strings.TrimPrefix(each.Name, path.Base(each.Cwd))
			}
		}
	}
}

func dropRepeatedNames(seen map[string]bool, listed []program) []program {
	var kept []program
	for _, each := range listed {
		if !seen[each.Name] {
			kept = append(kept, each)
		}
		seen[each.Name] = true
	}
	return kept
}
