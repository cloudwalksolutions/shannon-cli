package cmd

import (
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
	latest, err := findLatestRelease(env, env.Deployment.Repository)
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
	name := path.Base(env.Deployment.Repository)
	installedAt := filepath.ToSlash(env.Self)
	for _, manager := range packageManagers {
		if strings.Contains(installedAt, manager.installsUnder) {
			if err := runAttached(env, nil, manager.command, manager.fetchNewest...); err != nil {
				return err
			}
			return runAttached(env, nil, manager.command, append(slices.Clone(manager.upgrade), name)...)
		}
	}
	latest, err := findLatestRelease(env, env.Deployment.Repository)
	if err != nil {
		return fmt.Errorf("finding the latest shannon: %w", err)
	}
	version := strings.TrimPrefix(latest.Tag, "v")
	if semver.Compare("v"+version, "v"+env.Version) <= 0 {
		fmt.Fprintln(env.Stdout, "shannon", env.Version, "is up to date")
		return nil
	}
	shannon := shannonPackagedFor(name, version, env.OS, env.Arch)
	asset, found := latest.asset(shannon.asset)
	if !found {
		return fmt.Errorf("no shannon %s for %s/%s", version, env.OS, env.Arch)
	}
	packed, err := asset.download()
	if err != nil {
		return err
	}
	data, err := shannon.unpack(packed)
	if err != nil {
		return err
	}
	if err := replaceSelf(env.Self, data); err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Updated shannon to", version)
	return nil
}

type packaged struct {
	asset  string
	unpack func(packed []byte) ([]byte, error)
}

func shannonPackagedFor(name, version, goos, goarch string) packaged {
	archive := name + "_" + version + "_" + goos + "_" + goarch
	if goos == "windows" {
		return packaged{archive + ".zip", func(packed []byte) ([]byte, error) { return unpackZip(packed, "shannon.exe") }}
	}
	return packaged{archive + ".tar.gz", func(packed []byte) ([]byte, error) { return unpackTgz(packed, "shannon") }}
}

func replaceSelf(self string, data []byte) error {
	_ = os.Remove(self + ".old")
	if err := os.WriteFile(self+".new", data, 0o755); err != nil {
		return err
	}
	if err := os.Rename(self, self+".old"); err != nil {
		return err
	}
	return os.Rename(self+".new", self)
}

func updateTools(env Env) error {
	agent, err := ensureAgent(env)
	if err != nil {
		return err
	}
	if err := runAttached(env, []string{agentDirVariable(env)}, agent, "update", "--all"); err != nil {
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
