package cmd

import "fmt"

func initProject(env Env) error {
	here := project(env.Project)
	runners := here.runners()
	if len(runners) == 0 {
		fmt.Fprintln(env.Stdout, "Found no test commands, so wrote no .pi/test-runners.json")
		return nil
	}
	return here.keepRunners(runners)
}
