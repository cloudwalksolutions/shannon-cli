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

type version string

func parseVersionTag(tag string) version {
	return version(strings.TrimPrefix(tag, "v"))
}

func (v version) tag() string {
	return "v" + string(v)
}

func (v version) isRelease() bool {
	return semver.IsValid(v.tag())
}

func (v version) isOlderThan(other version) bool {
	return semver.Compare(v.tag(), other.tag()) < 0
}

func checkForUpdate(env Env) {
	if os.Getenv("SHANNON_NO_UPDATE_CHECK") != "" || !version(env.Version).isRelease() {
		return
	}
	markerFile := env.shannonHome().path("update-check")
	if info, err := os.Stat(markerFile); err == nil && time.Since(info.ModTime()) < 24*time.Hour {
		return
	}
	_ = os.WriteFile(markerFile, nil, 0o600)
	latest, err := findLatestRelease(env, env.Deployment.Repository, env.Timeouts.Quick)
	if err == nil && version(env.Version).isOlderThan(parseVersionTag(latest.Tag)) {
		fmt.Fprintf(env.Stderr, "shannon %s is out; run: shannon update\n", parseVersionTag(latest.Tag))
	}
}

func update(env Env) error {
	if err := updateShannon(env); err != nil {
		return err
	}
	return updateTools(env)
}

type packageManager struct {
	installDir  string
	command     string
	refreshArgs []string
	upgradeArgs []string
}

var packageManagers = []packageManager{
	{"/Caskroom/", "brew", []string{"update"}, []string{"upgrade", "--cask"}},
	{"/scoop/apps/", "scoop", []string{"update"}, []string{"update"}},
}

func findPackageManager(programPath string) (packageManager, bool) {
	for _, manager := range packageManagers {
		if strings.Contains(filepath.ToSlash(programPath), manager.installDir) {
			return manager, true
		}
	}
	return packageManager{}, false
}

func (m packageManager) upgrade(env Env, name string) error {
	if err := runAttached(env, nil, m.command, m.refreshArgs...); err != nil {
		return err
	}
	return runAttached(env, nil, m.command, append(slices.Clone(m.upgradeArgs), name)...)
}

func updateShannon(env Env) error {
	if !version(env.Version).isRelease() {
		fmt.Fprintln(env.Stdout, "This shannon was built from source, so it is left as it is")
		return nil
	}
	name := path.Base(env.Deployment.Repository)
	if target, err := filepath.EvalSymlinks(env.Self); err == nil {
		env.Self = target
	}
	if manager, found := findPackageManager(env.Self); found {
		return manager.upgrade(env, name)
	}
	latest, err := findLatestRelease(env, env.Deployment.Repository, env.Timeouts.Download)
	if err != nil {
		return fmt.Errorf("finding the latest shannon: %w", err)
	}
	newest := parseVersionTag(latest.Tag)
	if !version(env.Version).isOlderThan(newest) {
		fmt.Fprintln(env.Stdout, "shannon", env.Version, "is up to date")
		return nil
	}
	if err := latest.install(pickShannonPackage(name, string(newest), env.platform()), env.Self, env.platform()); err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Updated shannon to", newest)
	return nil
}

func pickShannonPackage(name, version string, p platform) releasePackage {
	label := fmt.Sprintf("shannon %s for %s", version, p)
	archive := name + "_" + version + "_" + p.os + "_" + p.arch
	if p.isWindows() {
		return releasePackage{label, archive + ".zip", "shannon.exe"}
	}
	return releasePackage{label, archive + ".tar.gz", "shannon"}
}

func updateTools(env Env) error {
	agent, err := ensureAgent(env)
	if err != nil {
		return err
	}
	if err := runAttached(env, []string{env.shannonHome().agentFolder().envVar()}, agent, "update", "--all"); err != nil {
		return err
	}
	if err := installCloudflared(env, locateCloudflared(env)); err != nil {
		return err
	}
	if _, err := exec.LookPath("ollama"); env.UpdateOllama && err == nil {
		return installer{env.OllamaInstaller, "Ollama's"}.run(env)
	}
	return nil
}

func runAttached(env Env, extraEnv []string, name string, args ...string) error {
	command := exec.Command(name, args...)
	command.Env = append(os.Environ(), extraEnv...)
	command.Stdin, command.Stdout, command.Stderr = env.Stdin, env.Stdout, env.Stderr
	return command.Run()
}
