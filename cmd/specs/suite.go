package specs

import "slices"

// State says whether a spec runs, as marked in its source.
type State string

// The states a spec can be written in.
const (
	// Enforced is a spec that runs.
	Enforced State = ""
	// Pending is a spec that is written but has no body to run yet.
	Pending State = "pending"
	// Skipped is a spec marked not to run.
	Skipped State = "skipped"
	// Focused is a spec marked to run alone.
	Focused State = "focused"
	// Generated is a spec written once that the runner turns into several.
	Generated State = "each"
)

// Spec is one requirement: a single test, scenario or case.
type Spec struct {
	Name  string
	State State
	// Line is the one-based line the spec starts on, or zero when unknown.
	Line int
	Tags []string
}

// Suite is a named group of specs and of further suites.
type Suite struct {
	Name string
	// Line is the one-based line the suite starts on, or zero when unknown.
	Line   int
	Tags   []string
	Suites []Suite
	Specs  []Spec
}

// Add puts child inside the suite. A child holding no specs is added as a
// spec of the same name, since a group with nothing in it is itself the
// requirement.
func (s *Suite) Add(child Suite) {
	if child.CountSpecs() == 0 {
		s.Specs = append(s.Specs, Spec{Name: child.Name, Line: child.Line})
		return
	}
	s.Suites = append(s.Suites, child)
}

// AddChildrenOf puts the specs and suites of other directly inside the suite,
// leaving out other itself.
func (s *Suite) AddChildrenOf(other Suite) {
	s.Specs = append(s.Specs, other.Specs...)
	s.Suites = append(s.Suites, other.Suites...)
}

// MergeSuites joins suites that share a name at the same depth into one,
// keeping the order each name first appears in.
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

// CountSpecs returns how many specs the suite holds at any depth.
func (s Suite) CountSpecs() int {
	count := len(s.Specs)
	for _, each := range s.Suites {
		count += each.CountSpecs()
	}
	return count
}
