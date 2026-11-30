package main

import (
	"errors"
	"os"
	"os/exec"
	"os/signal"
)

func handOver(agent string, argv, env []string) error {
	child := exec.Command(agent, argv[1:]...)
	child.Env = env
	child.Stdin, child.Stdout, child.Stderr = os.Stdin, os.Stdout, os.Stderr
	signal.Ignore(os.Interrupt)
	err := child.Run()
	var exited *exec.ExitError
	if errors.As(err, &exited) {
		os.Exit(exited.ExitCode())
	}
	return err
}
