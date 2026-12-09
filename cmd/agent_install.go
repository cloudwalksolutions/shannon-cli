package cmd

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

func findAgent(env Env) (string, bool) {
	name := env.platform().nameProgram("pi", ".cmd")
	for _, dir := range []string{string(env.shannonHome().agentFolder()), env.Agent} {
		launcher := filepath.Join(dir, "bin", name)
		if _, err := os.Stat(launcher); err == nil {
			return launcher, true
		}
	}
	return "", false
}

func ensureAgent(env Env) (string, error) {
	if launcher, installed := findAgent(env); installed {
		return launcher, updateOldAgent(env, launcher)
	}
	if !env.Interactive {
		return "", errors.New("run shannon in a terminal once to finish setting up")
	}
	agentInstaller := installer{env.AgentInstaller, "the agent's"}
	if err := agentInstaller.runDetached(env, env.shannonHome().agentFolder().envVar()); err != nil {
		return "", err
	}
	launcher, installed := findAgent(env)
	if !installed {
		return "", errors.New("the agent's installer finished without installing it")
	}
	return launcher, nil
}

type installer struct{ url, owner string }

func (i installer) run(env Env) error {
	command, remove, err := i.download(env)
	defer remove()
	if err != nil {
		return err
	}
	return command.Run()
}

func (i installer) runDetached(env Env, envVar string) error {
	command, remove, err := i.download(env)
	defer remove()
	if err != nil {
		return err
	}
	command.Env = append(command.Env, envVar)
	return runDetached(env, command)
}

func (i installer) download(env Env) (command *exec.Cmd, remove func(), err error) {
	scriptPath := env.shannonHome().path("installer" + path.Ext(i.url))
	remove = func() { _ = os.Remove(scriptPath) }
	script, err := fetch(i.url, env.Timeouts.Download)
	if err != nil {
		return nil, remove, fmt.Errorf("fetching %s installer: %w", i.owner, err)
	}
	_ = os.MkdirAll(filepath.Dir(scriptPath), 0o700)
	if err := os.WriteFile(scriptPath, script, 0o600); err != nil {
		return nil, remove, err
	}
	command = exec.Command(env.Shell[0], append(slices.Clone(env.Shell[1:]), scriptPath)...)
	command.Stdin, command.Stdout, command.Stderr = env.Stdin, env.Stderr, env.Stderr
	command.Env = slices.DeleteFunc(os.Environ(), func(variable string) bool {
		return strings.HasPrefix(variable, "PI_CODING_AGENT_DIR=")
	})
	return command, remove, nil
}
