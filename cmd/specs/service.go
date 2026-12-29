package specs

import (
	"cmp"
	"os"
	"path"
	"path/filepath"
	"slices"
)

const projectRoot = "."

// Project is the path of the root folder the listing is made in.
type Project string

func (p Project) path(file string) string {
	return filepath.Join(string(p), filepath.FromSlash(file))
}

func (p Project) relativize(walked string) string {
	located, _ := filepath.Rel(string(p), walked)
	return filepath.ToSlash(located)
}

func (p Project) hasAny(folder string, patterns []string) bool {
	entries, _ := os.ReadDir(p.path(folder))
	return slices.ContainsFunc(entries, func(entry os.DirEntry) bool {
		return slices.ContainsFunc(patterns, func(pattern string) bool {
			matches, _ := filepath.Match(pattern, entry.Name())
			return matches
		})
	})
}

func (p Project) findServiceFolder(file string, manifests []string) string {
	folder := path.Dir(file)
	for folder != projectRoot && !p.hasAny(folder, manifests) {
		folder = path.Dir(folder)
	}
	return folder
}

// Service is a folder holding one of the manifests named in settings, with
// the test files under it that belong to no deeper service. Files outside
// every such folder belong to the service of the project root.
type Service struct {
	// Folder is slash-separated and relative to the project root, which is
	// itself written as a dot.
	Folder string
	Files  []SuiteFile
	Layers []ListedLayer
}

func (p Project) groupByService(files []SuiteFile, manifests []string) []Service {
	var services []Service
	for _, file := range files {
		found := p.findServiceFolder(file.Path, manifests)
		at := slices.IndexFunc(services, func(each Service) bool { return each.Folder == found })
		if at < 0 {
			at, services = len(services), append(services, Service{Folder: found})
		}
		services[at].Files = append(services[at].Files, file)
	}
	slices.SortFunc(services, func(one, other Service) int { return cmp.Compare(one.Folder, other.Folder) })
	return services
}
