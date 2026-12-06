package cmd

import "os/exec"

func runCutOffFromTheTerminal(_ Env, installer *exec.Cmd) error {
	return installer.Run()
}
