package cmd

type outcome int

const (
	wrote outcome = iota
	kept
	foundNothingFor
)

type step struct {
	file string
	did  outcome
}

const (
	runnersFile = ".pi/test-runners.json"
	factsFile   = "AGENTS.md"
)

func (p project) setUp() ([]step, error) {
	var steps []step
	for _, take := range []func() (step, error){p.setUpRunners, p.setUpFacts} {
		step, err := take()
		if err != nil {
			return steps, err
		}
		steps = append(steps, step)
	}
	return steps, nil
}

func (p project) setUpRunners() (step, error) {
	if p.has(runnersFile) {
		return step{runnersFile, kept}, nil
	}
	runners := p.runners()
	if len(runners) == 0 {
		return step{runnersFile, foundNothingFor}, nil
	}
	return step{runnersFile, wrote}, p.write(runnersFile, runnersDocument(runners))
}

func (p project) setUpFacts() (step, error) {
	return step{factsFile, wrote}, p.write(factsFile, factsDocument(p.name(), p.runners()))
}
