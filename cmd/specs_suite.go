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
	suites []suite
	specs  []spec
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
