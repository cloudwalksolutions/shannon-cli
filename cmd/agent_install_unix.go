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

var nodeIsTooOld = regexp.MustCompile(`Node\.js \S+ or newer is required`)

func runCutOffFromTheTerminal(env Env, installer *exec.Cmd) error {
	fmt.Fprintln(env.Stderr, "Setting up Shannon's agent…")
	printing, err := os.CreateTemp("", "shannon-installer-output-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = printing.Close()
		_ = os.Remove(printing.Name())
	}()
	installer.Stdin, installer.Stdout, installer.Stderr = nil, printing, printing
	installer.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := installer.Start(); err != nil {
		return err
	}
	interrupted := make(chan os.Signal, 1)
	if env.Notify != nil {
		env.Notify(interrupted, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
		defer signal.Stop(interrupted)
	}
	finished := make(chan struct{})
	go func() {
		err = installer.Wait()
		close(finished)
	}()
	stopEverythingItStarted := func() {
		_ = syscall.Kill(-installer.Process.Pid, syscall.SIGKILL)
		<-finished
	}
	select {
	case <-finished:
	case <-interrupted:
		stopEverythingItStarted()
		return errors.New("setting up Shannon's agent was interrupted")
	case <-time.After(env.Patience.Installer):
		stopEverythingItStarted()
		return fmt.Errorf("the agent's installer was stopped after %s", env.Patience.Installer)
	}
	if err == nil {
		return nil
	}
	printed, _ := os.ReadFile(printing.Name())
	_, _ = env.Stderr.Write(printed)
	if nodeIsTooOld.Match(printed) {
		return errors.New("install Node.js 22.19 or newer and npm, then run shannon again")
	}
	return err
}
