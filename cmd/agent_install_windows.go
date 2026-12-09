package cmd

import "os/exec"

func runDetached(_ Env, installer *exec.Cmd) error {
	return installer.Run()
}
