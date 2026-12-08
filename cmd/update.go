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

func versionTagged(tag string) version {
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

func noticeNewerShannon(env Env) {
	if os.Getenv("SHANNON_NO_UPDATE_CHECK") != "" || !version(env.Version).isRelease() {
		return
	}
	checked := env.shannonHome().file("update-check")
	if info, err := os.Stat(checked); err == nil && time.Since(info.ModTime()) < 24*time.Hour {
		return
	}
	_ = os.WriteFile(checked, nil, 0o600)
	latest, err := findLatestRelease(env, env.Deployment.Repository, env.Patience.Quick)
	if err == nil && version(env.Version).isOlderThan(versionTagged(latest.Tag)) {
		fmt.Fprintf(env.Stderr, "shannon %s is out; run: shannon update\n", versionTagged(latest.Tag))
	}
}

func update(env Env) error {
	if err := updateShannon(env); err != nil {
		return err
	}
	return updateTools(env)
}

type packageManager struct {
	installsUnder string
	command       string
	fetchNewest   []string
	upgradeWith   []string
}

var packageManagers = []packageManager{
	{"/Caskroom/", "brew", []string{"update"}, []string{"upgrade", "--cask"}},
	{"/scoop/apps/", "scoop", []string{"update"}, []string{"update"}},
}

func findPackageManagerOf(program string) (packageManager, bool) {
	for _, manager := range packageManagers {
		if strings.Contains(filepath.ToSlash(program), manager.installsUnder) {
			return manager, true
		}
	}
	return packageManager{}, false
}

func (m packageManager) upgrade(env Env, name string) error {
	if err := runAttached(env, nil, m.command, m.fetchNewest...); err != nil {
		return err
	}
	return runAttached(env, nil, m.command, append(slices.Clone(m.upgradeWith), name)...)
}

func updateShannon(env Env) error {
	if !version(env.Version).isRelease() {
		fmt.Fprintln(env.Stdout, "This shannon was built from source, so it is left as it is")
		return nil
	}
	name := path.Base(env.Deployment.Repository)
	if linkedTo, err := filepath.EvalSymlinks(env.Self); err == nil {
		env.Self = linkedTo
	}
	if manager, found := findPackageManagerOf(env.Self); found {
		return manager.upgrade(env, name)
	}
	latest, err := findLatestRelease(env, env.Deployment.Repository, env.Patience.Download)
	if err != nil {
		return fmt.Errorf("finding the latest shannon: %w", err)
	}
	newest := versionTagged(latest.Tag)
	if !version(env.Version).isOlderThan(newest) {
		fmt.Fprintln(env.Stdout, "shannon", env.Version, "is up to date")
		return nil
	}
	if err := latest.install(shannonPackagedFor(name, string(newest), env.platform()), env.Self, env.platform()); err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Updated shannon to", newest)
	return nil
}

func shannonPackagedFor(name, version string, on platform) packaged {
	what := fmt.Sprintf("shannon %s for %s", version, on)
	archive := name + "_" + version + "_" + on.os + "_" + on.arch
	if on.isWindows() {
		return packaged{what, archive + ".zip", "shannon.exe"}
	}
	return packaged{what, archive + ".tar.gz", "shannon"}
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
		return installer{env.OllamaInstaller, "Ollama's"}.run(env)
	}
	return nil
}

func runAttached(env Env, extra []string, name string, args ...string) error {
	command := exec.Command(name, args...)
	command.Env = append(os.Environ(), extra...)
	command.Stdin, command.Stdout, command.Stderr = env.Stdin, env.Stdout, env.Stderr
	return command.Run()
}
