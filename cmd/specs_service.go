package cmd

import (
	"cmp"
	"path"
	"slices"
)

type service struct {
	folder string
	files  []suiteFile
	layers []layer
}

func (p project) findServiceFolder(file string, manifests []string) string {
	checked := folder{p, path.Dir(file)}
	for checked.path != projectRoot && !checked.hasAny(manifests) {
		checked.path = path.Dir(checked.path)
	}
	return checked.path
}

func (f folder) hasAny(names []string) bool {
	return slices.ContainsFunc(names, f.has)
}

func (p project) groupByService(files []suiteFile, manifests []string) []service {
	var services []service
	for _, file := range files {
		found := p.findServiceFolder(file.path, manifests)
		at := slices.IndexFunc(services, func(each service) bool { return each.folder == found })
		if at < 0 {
			at, services = len(services), append(services, service{folder: found})
		}
		services[at].files = append(services[at].files, file)
	}
	slices.SortFunc(services, func(one, other service) int { return cmp.Compare(one.folder, other.folder) })
	return services
}

func (s service) format() []string {
	lines := []string{s.folder}
	for _, each := range s.layers {
		lines = append(lines, each.format(indentStep)...)
	}
	return lines
}
