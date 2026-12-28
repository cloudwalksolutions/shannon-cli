package cmd

type specState string

const (
	enforced specState = ""
	pending  specState = "pending"
)

type spec struct {
	name  string
	state specState
}

func (s spec) format() string {
	if s.state == enforced {
		return s.name
	}
	return s.name + " [" + string(s.state) + "]"
}

type suite struct {
	name   string
	tags   []string
	suites []suite
	specs  []spec
}

func (s *suite) add(child suite) {
	if child.countSpecs() == 0 {
		s.specs = append(s.specs, spec{name: child.name})
		return
	}
	s.suites = append(s.suites, child)
}

func (s *suite) addAll(other suite) {
	s.specs = append(s.specs, other.specs...)
	s.suites = append(s.suites, other.suites...)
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

const indentStep = "  "

func (s suite) format(indent string) []string {
	lines := []string{indent + s.name}
	for _, each := range s.specs {
		lines = append(lines, indent+indentStep+each.format())
	}
	for _, each := range s.suites {
		lines = append(lines, each.format(indent+indentStep)...)
	}
	return lines
}
