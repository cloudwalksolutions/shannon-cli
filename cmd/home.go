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

func (p platform) nameProgram(name, windowsExt string) string {
	if p.isWindows() {
		return name + windowsExt
	}
	return name
}

func (p platform) replaceProgram(path string, data []byte) error {
	info, err := os.Stat(path)
	if err != nil {
		return writeFileAtomic(path, data, 0o755)
	}
	write := func() error { return writeFileAtomic(path, data, info.Mode().Perm()) }
	if p.isWindows() {
		return installWithBackup(path, write)
	}
	return write()
}

func installWithBackup(path string, install func() error) error {
	backup, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".old.*")
	if err != nil {
		return err
	}
	_ = backup.Close()
	if err := os.Rename(path, backup.Name()); err != nil {
		_ = os.Remove(backup.Name())
		return err
	}
	if err := install(); err != nil {
		return errors.Join(err, os.Rename(backup.Name(), path))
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

func (h shannonHome) path(name ...string) string {
	return filepath.Join(append([]string{string(h)}, name...)...)
}

func (h shannonHome) agentFolder() agentFolder {
	return agentFolder(h.path("agent"))
}

type agentFolder string

func (a agentFolder) path(name ...string) string {
	return filepath.Join(append([]string{string(a)}, name...)...)
}

func (a agentFolder) envVar() string {
	return "PI_CODING_AGENT_DIR=" + string(a)
}
