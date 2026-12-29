package specs

import "slices"

type State string

const (
	Enforced  State = ""
	Pending   State = "pending"
	Skipped   State = "skipped"
	Focused   State = "focused"
	Generated State = "each"
)

type Spec struct {
	Name  string
	State State
	Line  int
	Tags  []string
}

type Suite struct {
	Name   string
	Line   int
	Tags   []string
	Suites []Suite
	Specs  []Spec
}

func (s *Suite) Add(child Suite) {
	if child.CountSpecs() == 0 {
		s.Specs = append(s.Specs, Spec{Name: child.Name, Line: child.Line})
		return
	}
	s.Suites = append(s.Suites, child)
}

func (s *Suite) AddChildrenOf(other Suite) {
	s.Specs = append(s.Specs, other.Specs...)
	s.Suites = append(s.Suites, other.Suites...)
}

func MergeSuites(suites []Suite) []Suite {
	var merged []Suite
	for _, each := range suites {
		at := slices.IndexFunc(merged, func(earlier Suite) bool { return earlier.Name == each.Name })
		if at < 0 {
			merged = append(merged, each)
			continue
		}
		merged[at].Specs = slices.Concat(merged[at].Specs, each.Specs)
		merged[at].Suites = slices.Concat(merged[at].Suites, each.Suites)
	}
	for at := range merged {
		merged[at].Suites = MergeSuites(merged[at].Suites)
	}
	return merged
}

func dropEmptySuites(suites []Suite) []Suite {
	var kept []Suite
	for _, each := range suites {
		if each.CountSpecs() > 0 {
			each.Suites = dropEmptySuites(each.Suites)
			kept = append(kept, each)
		}
	}
	return kept
}

func (s Suite) CountSpecs() int {
	count := len(s.Specs)
	for _, each := range s.Suites {
		count += each.CountSpecs()
	}
	return count
}
