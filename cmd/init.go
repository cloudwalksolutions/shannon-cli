package cmd

import "fmt"

var said = map[outcome]string{
	wrote:           "Wrote %s",
	kept:            "Kept %s, which was already there",
	foundNothingFor: "Found no test commands, so wrote no %s",
	moved:           "Moved what %s said into AGENTS.md, and linked it there",
}

func initProject(env Env) error {
	steps, err := project(env.Project).setUp()
	for _, step := range steps {
		fmt.Fprintf(env.Stdout, said[step.did]+"\n", step.file)
	}
	return err
}
