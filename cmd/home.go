package cmd

import "path/filepath"

type shannonHome string

func (env Env) shannonHome() shannonHome {
	return shannonHome(filepath.Join(env.Home, ".shannon"))
}

func (home shannonHome) file(name ...string) string {
	return filepath.Join(append([]string{string(home)}, name...)...)
}

func (home shannonHome) agentDir() string {
	return home.file("agent")
}
