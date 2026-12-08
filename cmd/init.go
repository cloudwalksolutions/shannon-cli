package cmd

import (
	"bufio"
	"fmt"
	"strings"
)

var reports = map[outcome]string{
	wrote:              "Wrote %s",
	kept:               "Kept %s, which was already there",
	foundNothingFor:    "Found no test commands, so wrote no %s",
	foundNoProgramsFor: "Found no servers or jobs, so wrote no %s",
	moved:              "Moved what %s said into AGENTS.md, and linked it there",
}

func (taken step) report() string {
	return fmt.Sprintf(reports[taken.did], taken.file)
}

const initPrompt = "/init"

func initProject(env Env) error {
	steps, err := project(env.Project).setUp()
	for _, step := range steps {
		fmt.Fprintln(env.Stdout, step.report())
	}
	if err != nil || !env.Interactive || !agreesTo(env, "Fill in AGENTS.md and the project's programs with Shannon now?") {
		return err
	}
	return startSession([]string{initPrompt}, env)
}

func agreesTo(env Env, offer string) bool {
	fmt.Fprint(env.Stderr, offer+" [Y/n] ")
	answer, err := bufio.NewReader(env.Stdin).ReadString('\n')
	return err == nil && !strings.HasPrefix(strings.ToLower(strings.TrimSpace(answer)), "n")
}
