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
	"time"

	"golang.org/x/mod/semver"
)

func noticeNewerShannon(env Env) {
	if os.Getenv("SHANNON_NO_UPDATE_CHECK") != "" || !semver.IsValid("v"+env.Version) {
		return
	}
	checked := env.shannonHome().file("update-check")
	if info, err := os.Stat(checked); err == nil && time.Since(info.ModTime()) < 24*time.Hour {
		return
	}
	_ = os.WriteFile(checked, nil, 0o600)
	latest, err := findLatestRelease(env, env.Deployment.Repository, quickAnswer)
	if err == nil && semver.Compare(latest.Tag, "v"+env.Version) > 0 {
		fmt.Fprintf(env.Stderr, "shannon %s is out; run: shannon update\n", strings.TrimPrefix(latest.Tag, "v"))
	}
}

func update(env Env) error {
	if err := updateShannon(env); err != nil {
		return err
	}
	return updateTools(env)
}

var packageManagers = []struct {
	installsUnder string
	command       string
	fetchNewest   []string
	upgrade       []string
}{
	{"/Caskroom/", "brew", []string{"update"}, []string{"upgrade", "--cask"}},
	{"/scoop/apps/", "scoop", []string{"update"}, []string{"update"}},
}

func updateShannon(env Env) error {
	if !semver.IsValid("v" + env.Version) {
		fmt.Fprintln(env.Stdout, "This shannon was built from source, so it is left as it is")
		return nil
	}
	name := path.Base(env.Deployment.Repository)
	if linkedTo, err := filepath.EvalSymlinks(env.Self); err == nil {
		env.Self = linkedTo
	}
	installedAt := filepath.ToSlash(env.Self)
	for _, manager := range packageManagers {
		if strings.Contains(installedAt, manager.installsUnder) {
			if err := runAttached(env, nil, manager.command, manager.fetchNewest...); err != nil {
				return err
			}
			return runAttached(env, nil, manager.command, append(slices.Clone(manager.upgrade), name)...)
		}
	}
	latest, err := findLatestRelease(env, env.Deployment.Repository, downloadMayStopArrivingFor)
	if err != nil {
		return fmt.Errorf("finding the latest shannon: %w", err)
	}
	version := strings.TrimPrefix(latest.Tag, "v")
	if semver.Compare("v"+version, "v"+env.Version) <= 0 {
		fmt.Fprintln(env.Stdout, "shannon", env.Version, "is up to date")
		return nil
	}
	data, err := latest.binary(shannonPackagedFor(name, version, env.OS, env.Arch))
	if err != nil {
		return err
	}
	if err := replaceSelf(env.OS, env.Self, data); err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Updated shannon to", version)
	return nil
}

func shannonPackagedFor(name, version, goos, goarch string) packaged {
	what := fmt.Sprintf("shannon %s for %s/%s", version, goos, goarch)
	archive := name + "_" + version + "_" + goos + "_" + goarch
	if goos == "windows" {
		return packaged{what, archive + ".zip", func(packed []byte) ([]byte, error) { return unpackZip(packed, "shannon.exe") }}
	}
	return packaged{what, archive + ".tar.gz", func(packed []byte) ([]byte, error) { return unpackTgz(packed, "shannon") }}
}

func replaceSelf(goos, self string, data []byte) error {
	mayRun := os.FileMode(0o755)
	if installed, err := os.Stat(self); err == nil {
		mayRun = installed.Mode().Perm()
	}
	takeItsPlace := func() error { return replaceWhole(self, data, mayRun) }
	if goos == "windows" {
		return withSelfSetAside(self, takeItsPlace)
	}
	return takeItsPlace()
}

func withSelfSetAside(self string, install func() error) error {
	aside, err := os.CreateTemp(filepath.Dir(self), filepath.Base(self)+".old.*")
	if err != nil {
		return err
	}
	_ = aside.Close()
	if err := os.Rename(self, aside.Name()); err != nil {
		_ = os.Remove(aside.Name())
		return err
	}
	if err := install(); err != nil {
		return errors.Join(err, os.Rename(aside.Name(), self))
	}
	return nil
}

func updateTools(env Env) error {
	agent, err := ensureAgent(env)
	if err != nil {
		return err
	}
	if err := runAttached(env, []string{env.shannonHome().agentFolder().variable()}, agent, "update", "--all"); err != nil {
		return err
	}
	if err := installCloudflared(env, locateCloudflared(env)); err != nil {
		return err
	}
	if _, err := exec.LookPath("ollama"); env.UpdateOllama && err == nil {
		return runInstaller(env, env.OllamaInstaller, "Ollama's")
	}
	return nil
}

func runAttached(env Env, extra []string, name string, args ...string) error {
	command := exec.Command(name, args...)
	command.Env = append(os.Environ(), extra...)
	command.Stdin, command.Stdout, command.Stderr = env.Stdin, env.Stdout, env.Stderr
	return command.Run()
}
