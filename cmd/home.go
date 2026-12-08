package cmd

import "path/filepath"

type shannonHome string

func (env Env) shannonHome() shannonHome {
	return shannonHome(filepath.Join(env.Home, ".shannon"))
}

func (home shannonHome) file(name ...string) string {
	return filepath.Join(append([]string{string(home)}, name...)...)
}

func (home shannonHome) agentFolder() agentFolder {
	return agentFolder(home.file("agent"))
}

type agentFolder string

func (folder agentFolder) file(name ...string) string {
	return filepath.Join(append([]string{string(folder)}, name...)...)
}

func (folder agentFolder) variable() string {
	return "PI_CODING_AGENT_DIR=" + string(folder)
}
