package cmd

import (
	"errors"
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
	installed, err := os.Stat(path)
	if err != nil {
		return replaceWhole(path, data, 0o755)
	}
	takeItsPlace := func() error { return replaceWhole(path, data, installed.Mode().Perm()) }
	if p.isWindows() {
		return withProgramSetAside(path, takeItsPlace)
	}
	return takeItsPlace()
}

func withProgramSetAside(path string, install func() error) error {
	aside, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".old.*")
	if err != nil {
		return err
	}
	_ = aside.Close()
	if err := os.Rename(path, aside.Name()); err != nil {
		_ = os.Remove(aside.Name())
		return err
	}
	if err := install(); err != nil {
		return errors.Join(err, os.Rename(aside.Name(), path))
	}
	return nil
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
