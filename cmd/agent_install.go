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

func locateAgent(env Env) (string, bool) {
	name := env.platform().nameProgram("pi", ".cmd")
	for _, installedIn := range []string{string(env.shannonHome().agentFolder()), env.Agent} {
		launcher := filepath.Join(installedIn, "bin", name)
		if _, err := os.Stat(launcher); err == nil {
			return launcher, true
		}
	}
	return "", false
}

func ensureAgent(env Env) (string, error) {
	if launcher, installed := locateAgent(env); installed {
		return launcher, nil
	}
	if !env.Interactive {
		return "", errors.New("run shannon in a terminal once to finish setting up")
	}
	agentsInstaller := installer{env.AgentInstaller, "the agent's"}
	if err := agentsInstaller.runCutOffFromTheTerminal(env, env.shannonHome().agentFolder().variable()); err != nil {
		return "", err
	}
	launcher, installed := locateAgent(env)
	if !installed {
		return "", errors.New("the agent's installer finished without installing it")
	}
	return launcher, nil
}

type installer struct{ url, whose string }

func (i installer) run(env Env) error {
	command, remove, err := i.download(env)
	defer remove()
	if err != nil {
		return err
	}
	return command.Run()
}

func (i installer) runCutOffFromTheTerminal(env Env, extra string) error {
	command, remove, err := i.download(env)
	defer remove()
	if err != nil {
		return err
	}
	command.Env = append(command.Env, extra)
	return runCutOffFromTheTerminal(env, command)
}

func (i installer) download(env Env) (command *exec.Cmd, remove func(), err error) {
	saved := env.shannonHome().file("installer" + path.Ext(i.url))
	remove = func() { _ = os.Remove(saved) }
	script, err := fetch(i.url, env.Patience.Download)
	if err != nil {
		return nil, remove, fmt.Errorf("fetching %s installer: %w", i.whose, err)
	}
	_ = os.MkdirAll(filepath.Dir(saved), 0o700)
	if err := os.WriteFile(saved, script, 0o600); err != nil {
		return nil, remove, err
	}
	command = exec.Command(env.Shell[0], append(slices.Clone(env.Shell[1:]), saved)...)
	command.Stdin, command.Stdout, command.Stderr = env.Stdin, env.Stderr, env.Stderr
	command.Env = slices.DeleteFunc(os.Environ(), func(variable string) bool {
		return strings.HasPrefix(variable, "PI_CODING_AGENT_DIR=")
	})
	return command, remove, nil
}
