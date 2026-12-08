package cmd

import (
	"os"
	"path/filepath"
)

type platform struct{ os, arch string }

func (env Env) platform() platform {
	return platform{env.OS, env.Arch}
}

func (p platform) isWindows() bool {
	return p.os == "windows"
}

func (p platform) nameProgram(name, onWindows string) string {
	if p.isWindows() {
		return name + onWindows
	}
	return name
}

func (p platform) replaceProgram(path string, data []byte) error {
	mayRun := os.FileMode(0o755)
	if installed, err := os.Stat(path); err == nil {
		mayRun = installed.Mode().Perm()
	}
	takeItsPlace := func() error { return replaceWhole(path, data, mayRun) }
	if p.isWindows() {
		return withSelfSetAside(path, takeItsPlace)
	}
	return takeItsPlace()
}

func (p platform) String() string {
	return p.os + "/" + p.arch
}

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
