package specs

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
)

// Request says which part of a project to list.
type Request struct {
	Path  string
	Layer string
	// Exact asks each framework's own runner for the names it resolves at
	// run time, which runs the project's tooling.
	Exact bool
}

func (r Request) keepLayers(layers []ListedLayer) []ListedLayer {
	return slices.DeleteFunc(layers, func(each ListedLayer) bool {
		return r.Layer != EveryLayer && r.Layer != each.Name
	})
}

// SuiteFile is one test file with the suites a framework read from it.
type SuiteFile struct {
	Path      string
	Framework Framework
	Suites    []Suite
}

// UnreadFile is a file or folder that could not be read, or not fully.
type UnreadFile struct {
	File string
	Err  error
}

// Listing is the answer to a Request.
type Listing struct {
	Services []Service
	Unread   []UnreadFile
	// Problems holds the runners that could not be asked for exact names.
	Problems []error
}

// ListSpecs lists the specs the request asks for, by service and layer.
func (s Settings) ListSpecs(in Project, asked Request) Listing {
	listing := Listing{}
	var files []SuiteFile
	files, listing.Unread = in.readSuiteFiles(asked.Path, s)
	for _, each := range in.groupByService(files, s.Manifests) {
		if asked.Exact {
			var problems []error
			each.Files, problems = each.askRunnersForSpecs(in)
			listing.Problems = append(listing.Problems, problems...)
		}
		each.Layers = asked.keepLayers(s.groupByLayer(each.Files))
		if len(each.Layers) > 0 {
			listing.Services = append(listing.Services, each)
		}
	}
	return listing
}

func (p Project) readSuiteFiles(listed string, settings Settings) (files []SuiteFile, unread []UnreadFile) {
	start := p.path(listed)
	_ = filepath.WalkDir(start, func(walked string, entry fs.DirEntry, err error) error {
		file := p.relativize(walked)
		switch {
		case err != nil:
			unread = append(unread, UnreadFile{file, err})
			return fs.SkipDir
		case entry.IsDir() && walked != start && settings.Skipped.MatchAny(file):
			return fs.SkipDir
		case !entry.IsDir() && settings.readsFileNamed(file):
			read, err := settings.readSuiteFile(file, walked)
			if err != nil {
				unread = append(unread, UnreadFile{file, err})
			}
			if len(read.Suites) > 0 {
				files = append(files, read)
			}
		}
		return nil
	})
	return files, unread
}

func (s Settings) readSource(walked string) ([]byte, error) {
	described, err := os.Stat(walked)
	if err != nil {
		return nil, err
	}
	if described.Size() > s.LargestFile {
		return nil, fmt.Errorf("it is larger than %d bytes", s.LargestFile)
	}
	return os.ReadFile(walked)
}

func (s Settings) readSuiteFile(file, walked string) (SuiteFile, error) {
	source, err := s.readSource(walked)
	if err != nil {
		return SuiteFile{}, err
	}
	read := File{Path: file, Source: source}
	reads, found := s.findFramework(read)
	if !found {
		return SuiteFile{}, nil
	}
	suites, err := reads.readSuites(read)
	return SuiteFile{Path: file, Framework: reads, Suites: dropEmptySuites(suites)}, err
}
