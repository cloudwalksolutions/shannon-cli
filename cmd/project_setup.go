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
	file    string
	outcome outcome
}

const (
	runnersFile    = ".shannon/test-runners"
	programsFile   = ".shannon/programs"
	agentsFile     = "AGENTS.md"
	claudeFile     = "CLAUDE.md"
	claudeFolder   = ".claude"
	agentsFileLink = "@AGENTS.md"
)

func (p project) setUp() ([]step, error) {
	var steps []step
	for _, run := range []func() ([]step, error){p.writeRunnersFileIfMissing, p.writeProgramsFileIfMissing, p.writeAgentsFileIfMissing, p.linkClaudeFile} {
		done, err := run()
		steps = append(steps, done...)
		if err != nil {
			return steps, err
		}
	}
	return steps, nil
}

func (p project) writeRunnersFileIfMissing() ([]step, error) {
	runners := p.findRunners()
	return p.writeSettingsIfMissing(runnersFile, map[string]any{"runners": runners}, len(runners) == 0)
}

func (p project) writeProgramsFileIfMissing() ([]step, error) {
	found := p.findPrograms()
	return p.writeSettingsIfMissing(programsFile, found, found.isEmpty())
}

func (p project) writeSettingsIfMissing(name string, settings any, isEmpty bool) ([]step, error) {
	file, exists := p.findSettingsFile(name)
	switch {
	case exists:
		return []step{{file, kept}}, nil
	case isEmpty:
		return []step{{file, foundNothing}}, nil
	}
	return stepUnlessFailed(step{file, wrote}, p.write(file, encodeYAML(settings)))
}

func stepUnlessFailed(done step, err error) ([]step, error) {
	if err != nil {
		return nil, err
	}
	return []step{done}, nil
}

func (p project) writeAgentsFileIfMissing() ([]step, error) {
	if p.has(agentsFile) {
		return []step{{agentsFile, kept}}, nil
	}
	return stepUnlessFailed(step{agentsFile, wrote}, p.write(agentsFile, formatAgentsFile(p.name())))
}

func (p project) linkClaudeFile() ([]step, error) {
	contents, err := p.read(claudeFile)
	if err != nil {
		return nil, err
	}
	claudeText := strings.TrimSpace(contents)
	isLinked := claudeText == agentsFileLink
	hasClaude := claudeText != "" || p.has(claudeFolder)
	switch {
	case isLinked || !hasClaude || p.isSameFile(claudeFile, agentsFile):
		return nil, nil
	case claudeText == "":
		return stepUnlessFailed(step{claudeFile, wrote}, p.writeClaudeLink())
	}
	if err := p.appendToAgentsFile(claudeText); err != nil {
		return nil, err
	}
	return stepUnlessFailed(step{claudeFile, moved}, p.writeClaudeLink())
}

func (p project) appendToAgentsFile(text string) error {
	contents, err := p.read(agentsFile)
	if err != nil || strings.Contains(contents, text) {
		return err
	}
	return p.write(agentsFile, []byte(contents+"\n"+text+"\n"))
}

func (p project) writeClaudeLink() error {
	return p.write(claudeFile, []byte(agentsFileLink+"\n"))
}
