package cmd

import "strings"

type outcome int

const (
	wrote outcome = iota
	kept
	foundNothing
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
	runners := p.findRunners()
	return p.writeSettingsIfMissing(runnersFile, map[string]any{"runners": runners}, len(runners) == 0)
}

func (p project) setUpPrograms() ([]step, error) {
	found := p.findPrograms()
	return p.writeSettingsIfMissing(programsFile, found, found.isEmpty())
}

func (p project) writeSettingsIfMissing(named string, found any, isEmpty bool) ([]step, error) {
	file, written := p.settingsFile(named)
	switch {
	case written:
		return []step{{file, kept}}, nil
	case isEmpty:
		return []step{{file, foundNothing}}, nil
	}
	return stepUnlessFailed(step{file, wrote}, p.write(file, settingsDocument(found)))
}

func stepUnlessFailed(taken step, err error) ([]step, error) {
	if err != nil {
		return nil, err
	}
	return []step{taken}, nil
}

func (p project) setUpFacts() ([]step, error) {
	if p.has(factsFile) {
		return []step{{factsFile, kept}}, nil
	}
	return stepUnlessFailed(step{factsFile, wrote}, p.write(factsFile, factsDocument(p.name())))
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
		return stepUnlessFailed(step{claudeFile, wrote}, p.linkClaudeToFacts())
	}
	if err := p.addToFacts(claudeSays); err != nil {
		return nil, err
	}
	return stepUnlessFailed(step{claudeFile, moved}, p.linkClaudeToFacts())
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
