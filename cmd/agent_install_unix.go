//go:build !windows

package cmd

import (
	"bytes"
	"errors"
	"fmt"
	"os/exec"
	"syscall"
)

func runCutOffFromTheTerminal(env Env, installer *exec.Cmd) error {
	fmt.Fprintln(env.Stderr, "Setting up Shannon's agent…")
	installer.Stdin, installer.Stdout, installer.Stderr = nil, nil, nil
	installer.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	printed, err := installer.CombinedOutput()
	if err == nil {
		return nil
	}
	_, _ = env.Stderr.Write(printed)
	if bytes.Contains(printed, []byte("Node.js")) {
		return errors.New("install Node.js 22.19 or newer and npm, then run shannon again")
	}
	return err
}
