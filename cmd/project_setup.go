package cmd

import "strings"

type outcome int

const (
	wrote outcome = iota
	kept
	foundNothingFor
	moved
)

type step struct {
	file string
	did  outcome
}

const (
	runnersFile  = ".pi/test-runners.json"
	factsFile    = "AGENTS.md"
	claudeFile   = "CLAUDE.md"
	claudeFolder = ".claude"
	linkToFacts  = "@AGENTS.md"
)

func (p project) setUp() ([]step, error) {
	var steps []step
	for _, take := range []func() ([]step, error){p.setUpRunners, p.setUpFacts, p.setUpClaude} {
		taken, err := take()
		steps = append(steps, taken...)
		if err != nil {
			return steps, err
		}
	}
	return steps, nil
}

func (p project) setUpRunners() ([]step, error) {
	if p.has(runnersFile) {
		return []step{{runnersFile, kept}}, nil
	}
	runners := p.runners()
	if len(runners) == 0 {
		return []step{{runnersFile, foundNothingFor}}, nil
	}
	return []step{{runnersFile, wrote}}, p.write(runnersFile, runnersDocument(runners))
}

func (p project) setUpFacts() ([]step, error) {
	if p.has(factsFile) {
		return []step{{factsFile, kept}}, nil
	}
	return []step{{factsFile, wrote}}, p.write(factsFile, factsDocument(p.name()))
}

func (p project) setUpClaude() ([]step, error) {
	claudeSays := strings.TrimSpace(p.read(claudeFile))
	alreadyLinked := claudeSays == linkToFacts
	usesClaude := claudeSays != "" || p.has(claudeFolder)
	switch {
	case alreadyLinked || !usesClaude:
		return nil, nil
	case claudeSays == "":
		return []step{{claudeFile, wrote}}, p.linkClaudeToFacts()
	}
	if err := p.addToFacts(claudeSays); err != nil {
		return nil, err
	}
	return []step{{claudeFile, moved}}, p.linkClaudeToFacts()
}

func (p project) addToFacts(more string) error {
	return p.write(factsFile, []byte(p.read(factsFile)+"\n"+more+"\n"))
}

func (p project) linkClaudeToFacts() error {
	return p.write(claudeFile, []byte(linkToFacts+"\n"))
}
