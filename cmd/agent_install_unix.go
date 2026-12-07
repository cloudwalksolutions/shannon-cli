//go:build !windows

package cmd

import (
	"bytes"
	"errors"
	"fmt"
	"os/exec"
	"regexp"
	"syscall"
	"time"
)

var nodeIsTooOld = regexp.MustCompile(`Node\.js \S+ or newer is required`)

func runCutOffFromTheTerminal(env Env, installer *exec.Cmd) error {
	fmt.Fprintln(env.Stderr, "Setting up Shannon's agent…")
	var printed bytes.Buffer
	installer.Stdin, installer.Stdout, installer.Stderr = nil, &printed, &printed
	installer.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := installer.Start(); err != nil {
		return err
	}
	tookTooLong := time.AfterFunc(agentInstallerPatience, func() {
		_ = syscall.Kill(-installer.Process.Pid, syscall.SIGKILL)
	})
	err := installer.Wait()
	if !tookTooLong.Stop() {
		return fmt.Errorf("the agent's installer was stopped after %s", agentInstallerPatience)
	}
	if err == nil {
		return nil
	}
	_, _ = env.Stderr.Write(printed.Bytes())
	if nodeIsTooOld.Match(printed.Bytes()) {
		return errors.New("install Node.js 22.19 or newer and npm, then run shannon again")
	}
	return err
}
