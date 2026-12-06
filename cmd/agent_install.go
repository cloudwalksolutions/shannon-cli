package cmd

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

func locateAgent(env Env) string {
	name := "pi"
	if env.OS == "windows" {
		name += ".cmd"
	}
	return filepath.Join(env.Agent, "bin", name)
}

func ensureAgent(env Env) (string, error) {
	launcher := locateAgent(env)
	if _, err := os.Stat(launcher); err == nil {
		return launcher, nil
	}
	if !env.Interactive {
		return "", errors.New("run shannon in a terminal once to finish setting up")
	}
	if err := runInstaller(env, env.AgentInstaller, "the agent's"); err != nil {
		return "", err
	}
	if _, err := os.Stat(launcher); err != nil {
		return "", errors.New("the agent's installer finished without installing it")
	}
	return launcher, nil
}

func runInstaller(env Env, url, whose string) error {
	response, err := http.Get(url)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("fetching %s installer: %s", whose, response.Status)
	}
	script, _ := io.ReadAll(response.Body)
	saved := filepath.Join(env.Home, ".shannon", "installer"+path.Ext(url))
	_ = os.MkdirAll(filepath.Dir(saved), 0o700)
	if err := os.WriteFile(saved, script, 0o600); err != nil {
		return err
	}
	defer func() { _ = os.Remove(saved) }()
	installer := exec.Command(env.Shell[0], append(slices.Clone(env.Shell[1:]), saved)...)
	installer.Stdin, installer.Stdout, installer.Stderr = env.Stdin, env.Stderr, env.Stderr
	installer.Env = slices.DeleteFunc(os.Environ(), func(variable string) bool {
		return strings.HasPrefix(variable, "PI_CODING_AGENT_DIR=")
	})
	return installer.Run()
}
