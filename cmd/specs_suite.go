package cmd

import "slices"

type specState string

const (
	enforced specState = ""
	pending  specState = "pending"
	skipped  specState = "skipped"
	focused  specState = "focused"
)

type spec struct {
	name  string
	state specState
	line  int
	tags  []string
}

type suite struct {
	name   string
	line   int
	tags   []string
	suites []suite
	specs  []spec
}

func (s *suite) add(child suite) {
	if child.countSpecs() == 0 {
		s.specs = append(s.specs, spec{name: child.name, line: child.line})
		return
	}
	s.suites = append(s.suites, child)
}

func (s *suite) addAll(other suite) {
	s.specs = append(s.specs, other.specs...)
	s.suites = append(s.suites, other.suites...)
}

func mergeSuites(suites []suite) []suite {
	var merged []suite
	for _, each := range suites {
		at := slices.IndexFunc(merged, func(earlier suite) bool { return earlier.name == each.name })
		if at < 0 {
			merged = append(merged, each)
			continue
		}
		merged[at].specs = slices.Concat(merged[at].specs, each.specs)
		merged[at].suites = slices.Concat(merged[at].suites, each.suites)
	}
	for at := range merged {
		merged[at].suites = mergeSuites(merged[at].suites)
	}
	return merged
}

func dropEmptySuites(suites []suite) []suite {
	var kept []suite
	for _, each := range suites {
		if each.countSpecs() > 0 {
			each.suites = dropEmptySuites(each.suites)
			kept = append(kept, each)
		}
	}
	return kept
}

func (s suite) countSpecs() int {
	count := len(s.specs)
	for _, each := range s.suites {
		count += each.countSpecs()
	}
	return count
}
