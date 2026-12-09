package cmd

import (
	"bufio"
	"fmt"
	"path"
	"strings"
)

var stepFormats = map[outcome]string{
	wrote: "Wrote %s",
	kept:  "Kept %s, which was already there",
	moved: "Moved what %s said into AGENTS.md, and linked it there",
}

var foundNothingFormats = map[string]string{
	runnersFile:  "Found no test commands, so wrote no %s",
	programsFile: "Found no servers or jobs, so wrote no %s",
}

func (s step) format() string {
	if s.outcome == foundNothing {
		name := strings.TrimSuffix(s.file, path.Ext(s.file))
		return fmt.Sprintf(foundNothingFormats[name], s.file)
	}
	return fmt.Sprintf(stepFormats[s.outcome], s.file)
}

const initPrompt = "/init"

func initProject(env Env) error {
	steps, err := project(env.Project).setUp()
	for _, step := range steps {
		fmt.Fprintln(env.Stdout, step.format())
	}
	if err != nil || !env.Interactive || !confirm(env, "Fill in AGENTS.md, the project's programs and its test runners with Shannon now?") {
		return err
	}
	return startSession([]string{initPrompt}, env)
}

func confirm(env Env, question string) bool {
	fmt.Fprint(env.Stderr, question+" [Y/n] ")
	answer, err := bufio.NewReader(env.Stdin).ReadString('\n')
	return err == nil && !strings.HasPrefix(strings.ToLower(strings.TrimSpace(answer)), "n")
}
