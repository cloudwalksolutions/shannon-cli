package cmd_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	"github.com/onsi/gomega/types"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon, when a newer shannon is out", func() {
	var (
		home    string
		stderr  *bytes.Buffer
		version string
		checks  int

		isGitHubHanging bool
		timeouts        cmd.Timeouts
	)

	start := func() error {
		releases := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			checks++
			if isGitHubHanging {
				select {
				case <-r.Context().Done():
				case <-time.After(5 * time.Second):
				}
			}
			fmt.Fprint(w, `{"tag_name": "v1.2.4"}`)
		}))
		DeferCleanup(releases.Close)
		return cmd.Run(nil, cmd.Env{
			Timeouts:   timeouts,
			Version:    version,
			Home:       home,
			OS:         runtime.GOOS,
			Releases:   releases.URL,
			Agent:      locateAgentDir(home),
			Deployment: exampleDeployment,
			Stderr:     stderr,
			Exec:       func(string, []string, []string) error { return nil },
		})
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		installSpyAgent(home)
		installSpyCloudflared(home)
		stderr = &bytes.Buffer{}
		version, checks, isGitHubHanging, timeouts = "1.2.3", 0, false, cmd.Timeouts{}
	})

	It("starts without the news when GitHub takes too long to say", func() {
		isGitHubHanging = true
		timeouts.Quick = 50 * time.Millisecond
		started := time.Now()

		Expect(start()).To(Succeed())

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
		Expect(stderr.String()).To(BeEmpty())
	})

	It("says so once, and not again the same day", func() {
		Expect(start()).To(Succeed())
		Expect(stderr.String()).To(Equal("shannon 1.2.4 is out; run: shannon update\n"))

		stderr.Reset()
		Expect(start()).To(Succeed())
		Expect(stderr.String()).To(BeEmpty())
		Expect(checks).To(Equal(1))
	})

	It("says so again once a day has gone by", func() {
		Expect(start()).To(Succeed())
		yesterday := time.Now().Add(-25 * time.Hour)
		Expect(os.Chtimes(filepath.Join(home, ".shannon", "update-check"), yesterday, yesterday)).To(Succeed())
		stderr.Reset()

		Expect(start()).To(Succeed())

		Expect(stderr.String()).To(Equal("shannon 1.2.4 is out; run: shannon update\n"))
		Expect(checks).To(Equal(2))
	})

	DescribeTable("does not look",
		func(arrange func()) {
			arrange()

			Expect(start()).To(Succeed())

			Expect(checks).To(BeZero())
			Expect(stderr.String()).To(BeEmpty())
		},
		Entry("when the user turned the check off", func() { GinkgoT().Setenv("SHANNON_NO_UPDATE_CHECK", "1") }),
		Entry("when this shannon was not built as a release", func() { version = "dev" }),
	)
})

func packZip(name string, data []byte) []byte {
	var packed bytes.Buffer
	archive := zip.NewWriter(&packed)
	file, err := archive.Create(name)
	Expect(err).NotTo(HaveOccurred())
	_, err = file.Write(data)
	Expect(err).NotTo(HaveOccurred())
	Expect(archive.Close()).To(Succeed())
	return packed.Bytes()
}

func packShannonRelease(data []byte) (string, []byte) {
	if runtime.GOOS == "windows" {
		return "shannon-cli_1.2.4_windows_" + runtime.GOARCH + ".zip", packZip("shannon.exe", data)
	}
	return "shannon-cli_1.2.4_" + runtime.GOOS + "_" + runtime.GOARCH + ".tar.gz", packTgz("shannon", data)
}

func packCloudflaredRelease(data []byte) (string, []byte) {
	switch runtime.GOOS {
	case "darwin":
		return "cloudflared-darwin-" + runtime.GOARCH + ".tgz", packTgz("cloudflared", data)
	case "windows":
		return "cloudflared-windows-amd64.exe", data
	}
	return "cloudflared-linux-" + runtime.GOARCH, data
}

const userAgentDir = "/an-agent-of-the-users-own"

var _ = Describe("shannon update", func() {
	var (
		home     string
		self     string
		calls    string
		version  string
		stdout   *bytes.Buffer
		releases map[string]stubRelease
		timeouts cmd.Timeouts
	)

	run := func(args ...string) error {
		server := serveReleases(releases)
		return cmd.Run(args, cmd.Env{
			Timeouts:   timeouts,
			Version:    version,
			Self:       self,
			Home:       home,
			OS:         runtime.GOOS,
			Arch:       runtime.GOARCH,
			Releases:   server.URL,
			Agent:      locateAgentDir(home),
			Deployment: exampleDeployment,
			Stdin:      bytes.NewReader(nil),
			Stdout:     stdout,
			Stderr:     GinkgoWriter,
		})
	}

	publishShannon := func(tag string, data []byte) {
		name, packed := packShannonRelease(data)
		releases["acme/shannon-cli"] = stubRelease{tag: tag, assets: map[string]asset{name: {data: packed, digest: computeDigest(packed)}}}
	}

	BeforeEach(func() {
		home, timeouts = GinkgoT().TempDir(), cmd.Timeouts{}
		self = filepath.Join(GinkgoT().TempDir(), nameExecutable("shannon"))
		Expect(os.WriteFile(self, []byte("shannon 1.2.3"), 0o755)).To(Succeed())
		installSpyAgent(home)
		installSpyCloudflared(home)
		stdout = &bytes.Buffer{}
		version = "1.2.3"
		calls = filepath.Join(home, "calls")
		GinkgoT().Setenv("PI_CODING_AGENT_DIR", userAgentDir)
		script, _ := json.Marshal(map[string]any{"Log": calls, "LogEnv": "PI_CODING_AGENT_DIR"})
		Expect(os.WriteFile(filepath.Join(home, "script.json"), script, 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", filepath.Join(home, "script.json"))
		GinkgoT().Setenv("PATH", GinkgoT().TempDir())
		name, packed := packCloudflaredRelease([]byte("cloudflared 2026.12.1"))
		releases = map[string]stubRelease{
			"cloudflare/cloudflared": {assets: map[string]asset{name: {data: packed, digest: computeDigest(packed)}}},
		}
	})

	It("replaces itself with the latest release, then updates its agent with its packages, and cloudflared", func() {
		publishShannon("v1.2.4", []byte("shannon 1.2.4"))

		Expect(run("update")).To(Succeed())

		Expect(os.ReadFile(self)).To(Equal([]byte("shannon 1.2.4")))
		Expect(stdout.String()).To(ContainSubstring("Updated shannon to 1.2.4\n"))
		Expect(os.ReadFile(calls)).To(Equal([]byte("update --all PI_CODING_AGENT_DIR=" + filepath.Join(home, ".shannon", "agent") + "\n")))
		Expect(os.ReadFile(filepath.Join(home, ".shannon", "bin", nameExecutable("cloudflared")))).To(Equal([]byte("cloudflared 2026.12.1")))
	})

	It("puts the new cloudflared in place of the old one, and writes nothing into a copy a session may still be running", func() {
		publishShannon("v1.2.3", []byte("shannon 1.2.3"))
		installed := filepath.Join(home, ".shannon", "bin", nameExecutable("cloudflared"))
		before, err := os.ReadFile(installed)
		Expect(err).NotTo(HaveOccurred())
		stillRunning := filepath.Join(home, "cloudflared-still-running")
		Expect(os.Link(installed, stillRunning)).To(Succeed())

		Expect(run("update")).To(Succeed())

		Expect(os.ReadFile(stillRunning)).To(Equal(before))
		Expect(os.ReadFile(installed)).To(Equal([]byte("cloudflared 2026.12.1")))
	})

	It("installs its agent when shannon was never started on this machine", func() {
		publishShannon("v1.2.3", []byte("shannon 1.2.3"))
		launcher := installSpyAgent(home)
		Expect(os.RemoveAll(locateAgentDir(home))).To(Succeed())
		Expect(os.RemoveAll(filepath.Join(home, ".shannon"))).To(Succeed())
		script, _ := json.Marshal(map[string]any{"Replies": []map[string]any{{"Prefix": "", "Install": launcher}}})
		Expect(os.WriteFile(filepath.Join(home, "script.json"), script, 0o600)).To(Succeed())
		installer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, "install the agent")
		}))
		DeferCleanup(installer.Close)
		shell := filepath.Join(GinkgoT().TempDir(), nameExecutable("shell"))
		Expect(os.WriteFile(shell, spyBinary, 0o755)).To(Succeed())

		Expect(cmd.Run([]string{"update"}, cmd.Env{
			Version:        "1.2.3",
			Self:           self,
			Home:           home,
			OS:             runtime.GOOS,
			Arch:           runtime.GOARCH,
			Releases:       serveReleases(releases).URL,
			Agent:          locateAgentDir(home),
			Deployment:     exampleDeployment,
			AgentInstaller: installer.URL + "/install",
			Shell:          []string{shell},
			Interactive:    true,
			Stdin:          bytes.NewReader(nil),
			Stdout:         stdout,
			Stderr:         GinkgoWriter,
		})).To(Succeed())

		Expect(launcher).To(BeAnExistingFile())
	})

	DescribeTable("keeps itself, says it is up to date, and still updates its tools, when the latest release is",
		func(latest string) {
			publishShannon(latest, []byte("another shannon"))

			Expect(run("update")).To(Succeed())

			Expect(os.ReadFile(self)).To(Equal([]byte("shannon 1.2.3")))
			Expect(stdout.String()).To(ContainSubstring("shannon 1.2.3 is up to date\n"))
			Expect(os.ReadFile(calls)).To(HavePrefix("update "))
		},
		Entry("the one it is", "v1.2.3"),
		Entry("an older one", "v1.2.2"),
	)

	It("leaves a shannon built from source as it is, saying so, and still updates its tools", func() {
		version = "dev"
		publishShannon("v1.2.4", []byte("shannon 1.2.4"))

		Expect(run("update")).To(Succeed())

		Expect(os.ReadFile(self)).To(Equal([]byte("shannon 1.2.3")))
		Expect(stdout.String()).To(HavePrefix("This shannon was built from source, so it is left as it is\n"))
		Expect(os.ReadFile(calls)).To(HavePrefix("update "))
	})

	DescribeTable("leaves itself to the package manager that installed it, once that has fetched its newest list of packages",
		func(installedAt, manager, upgrade string) {
			const logged = " PI_CODING_AGENT_DIR=" + userAgentDir + "\n"
			self = filepath.Join(home, filepath.FromSlash(installedAt), nameExecutable("shannon"))
			Expect(os.MkdirAll(filepath.Dir(self), 0o700)).To(Succeed())
			Expect(os.WriteFile(self, []byte("shannon 1.2.3"), 0o755)).To(Succeed())
			installSpyTool(manager)
			publishShannon("v1.2.4", []byte("shannon 1.2.4"))

			Expect(run("update")).To(Succeed())

			Expect(os.ReadFile(self)).To(Equal([]byte("shannon 1.2.3")))
			called, _ := os.ReadFile(calls)
			Expect(string(called)).To(HavePrefix("update" + logged + upgrade + logged))
		},
		Entry("Homebrew", "opt/homebrew/Caskroom/shannon-cli/1.2.3", "brew", "upgrade --cask shannon-cli"),
		Entry("Scoop", "scoop/apps/shannon-cli/current", "scoop", "update shannon-cli"),
	)

	It("fails and upgrades nothing when its package manager cannot fetch its newest list", func() {
		self = filepath.Join(home, "opt", "homebrew", "Caskroom", "shannon-cli", "1.2.3", nameExecutable("shannon"))
		Expect(os.MkdirAll(filepath.Dir(self), 0o700)).To(Succeed())
		Expect(os.WriteFile(self, []byte("shannon 1.2.3"), 0o755)).To(Succeed())
		installSpyTool("brew")
		failing, _ := json.Marshal(map[string]any{"Log": calls, "Replies": []reply{{Prefix: "update", Exit: 1}}})
		Expect(os.WriteFile(filepath.Join(home, "script.json"), failing, 0o600)).To(Succeed())

		Expect(run("update")).NotTo(Succeed())

		called, _ := os.ReadFile(calls)
		Expect(string(called)).To(Equal("update\n"))
	})

	DescribeTable("re-runs Ollama's installer only where Ollama does not update itself, and only if it is installed",
		func(isSelfUpdating, installed bool, rerun types.GomegaMatcher) {
			publishShannon("v1.2.3", []byte("shannon 1.2.3"))
			if installed {
				installSpyTool("ollama")
			}
			installer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				fmt.Fprint(w, "install Ollama")
			}))
			DeferCleanup(installer.Close)
			shell := filepath.Join(GinkgoT().TempDir(), nameExecutable("shell"))
			Expect(os.WriteFile(shell, spyBinary, 0o755)).To(Succeed())

			Expect(cmd.Run([]string{"update"}, cmd.Env{
				Version:         "1.2.3",
				Self:            self,
				Home:            home,
				OS:              runtime.GOOS,
				Arch:            runtime.GOARCH,
				Releases:        serveReleases(releases).URL,
				Agent:           locateAgentDir(home),
				Deployment:      exampleDeployment,
				OllamaInstaller: installer.URL + "/install",
				UpdateOllama:    !isSelfUpdating,
				Shell:           []string{shell},
				Stdin:           bytes.NewReader(nil),
				Stdout:          stdout,
				Stderr:          GinkgoWriter,
			})).To(Succeed())

			Expect(os.ReadFile(calls)).To(rerun)
		},
		Entry("on Linux, installed", false, true, ContainSubstring("installer")),
		Entry("on Linux, not installed", false, false, Not(ContainSubstring("installer"))),
		Entry("on macOS and Windows", true, true, Not(ContainSubstring("installer"))),
	)

	It("gives up on a GitHub that accepts the call and never answers, instead of waiting on it", func() {
		releases[hangingGitHub] = stubRelease{}
		timeouts.Download = 100 * time.Millisecond
		started := time.Now()

		Expect(run("update")).To(MatchError(ContainSubstring("finding the latest shannon")))

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
	})

	DescribeTable("says why it could not update itself, and keeps the shannon it has",
		func(arrange func(), reason string) {
			arrange()

			Expect(run("update")).To(MatchError(ContainSubstring(reason)))

			Expect(os.ReadFile(self)).To(Equal([]byte("shannon 1.2.3")))
		},
		Entry("when no release can be found", func() {}, "finding the latest shannon"),
		Entry("when the release has nothing for this machine", func() {
			releases["acme/shannon-cli"] = stubRelease{tag: "v1.2.4", assets: map[string]asset{}}
		}, "no shannon 1.2.4 for "+runtime.GOOS+"/"+runtime.GOARCH),
		Entry("when the download does not match its checksum", func() {
			name, packed := packShannonRelease([]byte("shannon 1.2.4"))
			releases["acme/shannon-cli"] = stubRelease{tag: "v1.2.4", assets: map[string]asset{name: {data: packed, digest: computeDigest([]byte("other"))}}}
		}, "checksum"),
		Entry("when the release gives no checksum to hold the download to", func() {
			name, packed := packShannonRelease([]byte("shannon 1.2.4"))
			releases["acme/shannon-cli"] = stubRelease{tag: "v1.2.4", assets: map[string]asset{name: {data: packed}}}
		}, "checksum"),
		Entry("when the download is no longer there", func() {
			name, packed := packShannonRelease([]byte("shannon 1.2.4"))
			releases["acme/shannon-cli"] = stubRelease{tag: "v1.2.4", assets: map[string]asset{name: {data: packed, digest: computeDigest(packed), gone: true}}}
		}, "404"),
		Entry("when the archive does not hold shannon", func() {
			name, _ := packShannonRelease(nil)
			packed := packTgz("README.md", []byte("docs"))
			if runtime.GOOS == "windows" {
				packed = packZip("README.md", []byte("docs"))
			}
			releases["acme/shannon-cli"] = stubRelease{tag: "v1.2.4", assets: map[string]asset{name: {data: packed, digest: computeDigest(packed)}}}
		}, "the archive has no shannon"),
		Entry("when nothing can be written where it is installed", func() {
			publishShannon("v1.2.4", []byte("shannon 1.2.4"))
			Expect(os.Chmod(filepath.Dir(self), 0o500)).To(Succeed())
			DeferCleanup(os.Chmod, filepath.Dir(self), os.FileMode(0o700))
		}, "permission denied"),
	)

	It("follows the link it was started through to the package manager that installed it, and leaves the link a link", func() {
		caskPath := filepath.Join(home, "opt", "homebrew", "Caskroom", "shannon-cli", "1.2.3", nameExecutable("shannon"))
		Expect(os.MkdirAll(filepath.Dir(caskPath), 0o700)).To(Succeed())
		Expect(os.Rename(self, caskPath)).To(Succeed())
		Expect(os.Symlink(caskPath, self)).To(Succeed())
		installSpyTool("brew")
		publishShannon("v1.2.4", []byte("shannon 1.2.4"))

		Expect(run("update")).To(Succeed())

		called, _ := os.ReadFile(calls)
		Expect(string(called)).To(ContainSubstring("upgrade --cask shannon-cli"))
		Expect(os.Readlink(self)).To(Equal(caskPath))
		Expect(os.ReadFile(caskPath)).To(Equal([]byte("shannon 1.2.3")))
	})

	It("updates the shannon a link of the user's own points at, the link staying a link", func() {
		kept := filepath.Join(home, "tools", nameExecutable("shannon"))
		Expect(os.MkdirAll(filepath.Dir(kept), 0o700)).To(Succeed())
		Expect(os.Rename(self, kept)).To(Succeed())
		Expect(os.Symlink(kept, self)).To(Succeed())
		publishShannon("v1.2.4", []byte("shannon 1.2.4"))

		Expect(run("update")).To(Succeed())

		Expect(os.Readlink(self)).To(Equal(kept))
		Expect(os.ReadFile(kept)).To(Equal([]byte("shannon 1.2.4")))
	})

	It("takes the new shannon's place in one step, past leftovers of earlier updates, keeping who may run it and leaving nothing beside it", func() {
		if runtime.GOOS == "windows" {
			Skip("a running program cannot be replaced there; it is set aside first")
		}
		publishShannon("v1.2.4", []byte("shannon 1.2.4"))
		Expect(os.Chmod(self, 0o750)).To(Succeed())
		Expect(os.MkdirAll(filepath.Join(self+".new", "taken"), 0o700)).To(Succeed())
		Expect(os.MkdirAll(filepath.Join(self+".old", "taken"), 0o700)).To(Succeed())

		Expect(run("update")).To(Succeed())

		installed, err := os.Stat(self)
		Expect(err).NotTo(HaveOccurred())
		Expect(installed.Mode().Perm()).To(Equal(os.FileMode(0o750)))
		Expect(os.ReadFile(self)).To(Equal([]byte("shannon 1.2.4")))
		beside, err := filepath.Glob(self + ".*")
		Expect(err).NotTo(HaveOccurred())
		Expect(beside).To(ConsistOf(self+".new", self+".old"))
	})

	DescribeTable("says why it could not update its tools",
		func(arrange func(), reason string) {
			publishShannon("v1.2.3", []byte("shannon 1.2.3"))
			arrange()

			Expect(run("update")).To(MatchError(ContainSubstring(reason)))
		},
		Entry("when its agent is not installed and nobody is at the terminal", func() {
			Expect(os.RemoveAll(locateAgentDir(home))).To(Succeed())
		}, "run shannon in a terminal once to finish setting up"),
		Entry("when its agent's update fails", func() {
			script, _ := json.Marshal(map[string]any{"Replies": []map[string]any{{"Prefix": "update", "Exit": 1}}})
			Expect(os.WriteFile(filepath.Join(home, "script.json"), script, 0o600)).To(Succeed())
		}, "exit status 1"),
		Entry("when cloudflared cannot be fetched", func() {
			delete(releases, "cloudflare/cloudflared")
		}, "finding the latest cloudflared"),
	)
})
