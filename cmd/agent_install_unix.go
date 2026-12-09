//go:build !windows

package cmd

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"regexp"
	"syscall"
	"time"
)

var nodeTooOldPattern = regexp.MustCompile(`Node\.js \S+ or newer is required`)

func runDetached(env Env, installer *exec.Cmd) error {
	fmt.Fprintln(env.Stderr, "Setting up Shannon's agent…")
	output, err := os.CreateTemp("", "shannon-installer-output-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = output.Close()
		_ = os.Remove(output.Name())
	}()
	installer.Stdin, installer.Stdout, installer.Stderr = nil, output, output
	installer.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := installer.Start(); err != nil {
		return err
	}
	signals := make(chan os.Signal, 1)
	if env.Notify != nil {
		env.Notify(signals, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
		defer signal.Stop(signals)
	}
	done := make(chan struct{})
	go func() {
		err = installer.Wait()
		close(done)
	}()
	killProcessGroup := func() {
		_ = syscall.Kill(-installer.Process.Pid, syscall.SIGKILL)
		<-done
	}
	select {
	case <-done:
	case <-signals:
		killProcessGroup()
		return errors.New("setting up Shannon's agent was interrupted")
	case <-time.After(env.Timeouts.Installer):
		killProcessGroup()
		return fmt.Errorf("the agent's installer was stopped after %s", env.Timeouts.Installer)
	}
	if err == nil {
		return nil
	}
	printed, _ := os.ReadFile(output.Name())
	_, _ = env.Stderr.Write(printed)
	if nodeTooOldPattern.Match(printed) {
		return errors.New("install Node.js 22.19 or newer and npm, then run shannon again")
	}
	return err
}
