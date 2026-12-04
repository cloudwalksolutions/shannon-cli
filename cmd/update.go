package cmd

import (
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/mod/semver"
)

func noticeNewerShannon(env Env) {
	if os.Getenv("SHANNON_NO_UPDATE_CHECK") != "" || !semver.IsValid("v"+env.Version) {
		return
	}
	checked := filepath.Join(env.Home, ".shannon", "update-check")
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

func updateShannon(env Env) error {
	name := path.Base(env.Deployment.Repository)
	installedAt := filepath.ToSlash(env.Self)
	switch {
	case strings.Contains(installedAt, "/Caskroom/"):
		return runAttached(env, nil, "brew", "upgrade", "--cask", name)
	case strings.Contains(installedAt, "/scoop/apps/"):
		return runAttached(env, nil, "scoop", "update", name)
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
	archive := nameShannonArchive(name, version, env.OS, env.Arch)
	asset, found := findAsset(latest, archive)
	if !found {
		return fmt.Errorf("no shannon %s for %s/%s", version, env.OS, env.Arch)
	}
	packed, err := downloadAsset(asset)
	if err != nil {
		return err
	}
	data, err := unpackShannon(packed, env.OS)
	if err != nil {
		return err
	}
	if err := replaceSelf(env.Self, data); err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Updated shannon to", version)
	return nil
}

func nameShannonArchive(name, version, goos, goarch string) string {
	archive := name + "_" + version + "_" + goos + "_" + goarch
	if goos == "windows" {
		return archive + ".zip"
	}
	return archive + ".tar.gz"
}

func unpackShannon(packed []byte, goos string) ([]byte, error) {
	if goos == "windows" {
		return unpackZip(packed, "shannon.exe")
	}
	return unpackTgz(packed, "shannon")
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
	if err := runAttached(env, []string{"PI_CODING_AGENT_DIR=" + filepath.Join(env.Home, ".shannon", "agent")}, agent, "update", "--all"); err != nil {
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
