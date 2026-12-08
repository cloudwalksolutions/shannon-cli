package cmd

import "strings"

type outcome int

const (
	wrote outcome = iota
	kept
	foundNothingFor
	foundNoProgramsFor
	moved
)

type step struct {
	file string
	did  outcome
}

const (
	runnersFile  = ".shannon/test-runners"
	programsFile = ".shannon/programs"
	factsFile    = "AGENTS.md"
	claudeFile   = "CLAUDE.md"
	claudeFolder = ".claude"
	linkToFacts  = "@AGENTS.md"
)

func (p project) setUp() ([]step, error) {
	var steps []step
	for _, take := range []func() ([]step, error){p.setUpRunners, p.setUpPrograms, p.setUpFacts, p.setUpClaude} {
		taken, err := take()
		steps = append(steps, taken...)
		if err != nil {
			return steps, err
		}
	}
	return steps, nil
}

func (p project) setUpRunners() ([]step, error) {
	runners := p.runners()
	return p.setUpSettings(runnersFile, map[string]any{"runners": runners}, len(runners) == 0, foundNothingFor)
}

func (p project) setUpPrograms() ([]step, error) {
	found := p.findPrograms()
	return p.setUpSettings(programsFile, found, len(found.Servers)+len(found.Jobs) == 0, foundNoProgramsFor)
}

func (p project) setUpSettings(named string, found any, nothing bool, ifNothing outcome) ([]step, error) {
	file, written := p.settingsFile(named)
	switch {
	case written:
		return []step{{file, kept}}, nil
	case nothing:
		return []step{{file, ifNothing}}, nil
	}
	return reportOnceDone(step{file, wrote}, p.write(file, settingsDocument(found)))
}

func reportOnceDone(taken step, err error) ([]step, error) {
	if err != nil {
		return nil, err
	}
	return []step{taken}, nil
}

func (p project) setUpFacts() ([]step, error) {
	if p.has(factsFile) {
		return []step{{factsFile, kept}}, nil
	}
	return reportOnceDone(step{factsFile, wrote}, p.write(factsFile, factsDocument(p.name())))
}

func (p project) setUpClaude() ([]step, error) {
	written, err := p.read(claudeFile)
	if err != nil {
		return nil, err
	}
	claudeSays := strings.TrimSpace(written)
	alreadyLinked := claudeSays == linkToFacts
	usesClaude := claudeSays != "" || p.has(claudeFolder)
	switch {
	case alreadyLinked || !usesClaude || p.holdsAsOneFile(claudeFile, factsFile):
		return nil, nil
	case claudeSays == "":
		return reportOnceDone(step{claudeFile, wrote}, p.linkClaudeToFacts())
	}
	if err := p.addToFacts(claudeSays); err != nil {
		return nil, err
	}
	return reportOnceDone(step{claudeFile, moved}, p.linkClaudeToFacts())
}

func (p project) addToFacts(more string) error {
	facts, err := p.read(factsFile)
	if err != nil || strings.Contains(facts, more) {
		return err
	}
	return p.write(factsFile, []byte(facts+"\n"+more+"\n"))
}

func (p project) linkClaudeToFacts() error {
	return p.write(claudeFile, []byte(linkToFacts+"\n"))
}
