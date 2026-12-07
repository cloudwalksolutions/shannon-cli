package cmd_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"syscall"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	"github.com/onsi/gomega/types"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon, before its agent is installed", func() {
	var (
		home        string
		agent       string
		shell       string
		installer   *httptest.Server
		fetched     int
		interactive bool
		missing     bool
		cutOff      bool
		launched    *launch
		said        *bytes.Buffer

		neverAnswers bool
		stopsPartWay bool
	)

	var (
		installerPrints           string
		installerTakes            time.Duration
		installerLeavesRunningFor time.Duration
		theUserInterrupts         func(interrupted chan<- os.Signal)
	)

	launcherIn := func(folder string) string {
		if runtime.GOOS == "windows" {
			return filepath.Join(folder, "bin", "pi.cmd")
		}
		return filepath.Join(folder, "bin", "pi")
	}

	launcher := func() string { return launcherIn(agent) }

	run := func() error {
		return cmd.Run(nil, cmd.Env{
			Home:           home,
			OS:             runtime.GOOS,
			Agent:          agent,
			AgentInstaller: installer.URL + "/install",
			Shell:          []string{shell},
			Interactive:    interactive,
			Deployment:     example,
			Stdin:          bytes.NewReader(nil),
			Stdout:         GinkgoWriter,
			Stderr:         io.MultiWriter(GinkgoWriter, said),
			Notify: func(interrupted chan<- os.Signal, _ ...os.Signal) {
				if theUserInterrupts != nil {
					go func() {
						defer GinkgoRecover()
						theUserInterrupts(interrupted)
					}()
				}
			},
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	leftRunning := func() string { return filepath.Join(home, "left-running.pid") }

	whatTheInstallerLeftIsStillRunning := func() bool {
		written, err := os.ReadFile(leftRunning())
		Expect(err).NotTo(HaveOccurred())
		pid, err := strconv.Atoi(string(written))
		Expect(err).NotTo(HaveOccurred())
		left, _ := os.FindProcess(pid)
		return left.Signal(syscall.Signal(0)) == nil
	}

	answerInstall := func(installs string, exit int) {
		script, _ := json.Marshal(map[string]any{
			"Log":        filepath.Join(home, "installer-runs"),
			"LogSession": true,
			"LogEnv":     "PI_CODING_AGENT_DIR",
			"Replies": []map[string]any{{
				"Prefix": "", "Install": installs, "Out": installerPrints, "Exit": exit, "SleepMs": installerTakes.Milliseconds(),
				"Leaves": map[string]any{"RunningForMs": installerLeavesRunningFor.Milliseconds(), "PidIn": leftRunning()},
			}},
		})
		path := filepath.Join(home, "script.json")
		Expect(os.WriteFile(path, script, 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", path)
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		agent = filepath.Join(home, ".pi", "agent")
		shell = filepath.Join(GinkgoT().TempDir(), nameExecutable("shell"))
		Expect(os.WriteFile(shell, scriptedSpy, 0o755)).To(Succeed())
		installSpyCloudflared(home)
		fetched, interactive, missing, cutOff, launched, said = 0, true, false, false, nil, &bytes.Buffer{}
		neverAnswers, stopsPartWay = false, false
		installerPrints, installerTakes, installerLeavesRunningFor = "Pi Installer", 0, 0
		theUserInterrupts = nil
		installer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fetched++
			if missing {
				http.NotFound(w, r)
				return
			}
			if cutOff {
				w.Header().Set("Content-Length", "4096")
			}
			untilGivenUpOn := func() {
				select {
				case <-r.Context().Done():
				case <-time.After(5 * time.Second):
				}
			}
			if neverAnswers {
				untilGivenUpOn()
			}
			fmt.Fprint(w, "install the agent")
			if stopsPartWay {
				w.(http.Flusher).Flush()
				untilGivenUpOn()
			}
		}))
		DeferCleanup(installer.Close)
		GinkgoT().Setenv("PI_CODING_AGENT_DIR", filepath.Join(home, "an-agent-of-the-users-own"))
	})

	It("has its own installer install it into Shannon's folder, then starts it from there", func() {
		shannons := filepath.Join(home, ".shannon", "agent")
		answerInstall(launcherIn(shannons), 0)

		Expect(run()).To(Succeed())

		Expect(os.ReadFile(filepath.Join(home, "installer-runs"))).To(HaveSuffix(" PI_CODING_AGENT_DIR=" + shannons + "\n"))
		Expect(launched).NotTo(BeNil())
		Expect(launched.argv0).To(Equal(launcherIn(shannons)))
	})

	It("leaves neither the installer's script nor what it printed behind once it is done", func() {
		answerInstall(launcher(), 0)

		Expect(run()).To(Succeed())

		leftBehind, err := filepath.Glob(filepath.Join(home, ".shannon", "installer*"))
		Expect(err).NotTo(HaveOccurred())
		Expect(leftBehind).To(BeEmpty())
	})

	It("runs its installer cut off from the terminal, so the installer can ask nothing and start nothing itself", func() {
		if runtime.GOOS == "windows" {
			Skip("the Windows installer keeps its questions")
		}
		answerInstall(launcher(), 0)

		Expect(run()).To(Succeed())

		ran, _ := os.ReadFile(filepath.Join(home, "installer-runs"))
		Expect(string(ran)).To(ContainSubstring(" session=own "))
	})

	It("says it is setting up Shannon's agent, and keeps what the installer prints to itself", func() {
		answerInstall(launcher(), 0)

		Expect(run()).To(Succeed())

		Expect(said.String()).To(SatisfyAll(ContainSubstring("Setting up Shannon's agent"), Not(ContainSubstring(installerPrints))))
	})

	It("shows what the installer printed when the installer fails", func() {
		answerInstall(launcher(), 1)

		Expect(run()).NotTo(Succeed())

		Expect(said.String()).To(ContainSubstring(installerPrints))
	})

	It("says to install Node.js when the installer stopped for want of it", func() {
		installerPrints = "error: Node.js 22.19.0 or newer is required to install Pi."
		answerInstall(launcher(), 1)

		Expect(run()).To(MatchError(ContainSubstring("install Node.js 22.19 or newer and npm, then run shannon again")))
	})

	It("does not blame Node.js for a failure that only names the Node.js it ran on", func() {
		installerPrints = "npm error network request failed\nNode.js v24.1.0"
		answerInstall(launcher(), 1)

		Expect(run()).To(MatchError(ContainSubstring("exit status 1")))
	})

	It("gives up on an installer that never finishes, and says how long it waited", func() {
		if runtime.GOOS == "windows" {
			Skip("the Windows installer is left to the user to stop")
		}
		installerTakes, installerLeavesRunningFor = 5*time.Second, 5*time.Second
		answerInstall(launcher(), 0)
		DeferCleanup(cmd.WaitForTheAgentsInstallerOnly(300 * time.Millisecond))
		started := time.Now()

		Expect(run()).To(MatchError(ContainSubstring("the agent's installer was stopped after 300ms")))

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
		Expect(launched).To(BeNil())
		Eventually(whatTheInstallerLeftIsStillRunning).Should(BeFalse())
	})

	It("stops its installer and what that left running when the user interrupts, clears up after it, and says so", func() {
		if runtime.GOOS == "windows" {
			Skip("the Windows installer keeps the terminal, so Ctrl-C reaches it directly")
		}
		installerTakes, installerLeavesRunningFor = 5*time.Second, 5*time.Second
		answerInstall(launcher(), 0)
		theUserInterrupts = func(interrupted chan<- os.Signal) {
			Eventually(leftRunning()).Should(BeAnExistingFile())
			interrupted <- os.Interrupt
		}
		started := time.Now()

		Expect(run()).To(MatchError(ContainSubstring("interrupted")))

		Expect(time.Since(started)).To(BeNumerically("<", 3*time.Second))
		Expect(launched).To(BeNil())
		Eventually(whatTheInstallerLeftIsStillRunning).Should(BeFalse())
		leftBehind, err := filepath.Glob(filepath.Join(home, ".shannon", "installer*"))
		Expect(err).NotTo(HaveOccurred())
		Expect(leftBehind).To(BeEmpty())
	})

	It("does not wait for what its installer leaves running once the installer itself is done", func() {
		if runtime.GOOS == "windows" {
			Skip("the Windows installer keeps the terminal")
		}
		installerLeavesRunningFor = 5 * time.Second
		answerInstall(launcher(), 0)
		started := time.Now()

		Expect(run()).To(Succeed())

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
		Expect(launched).NotTo(BeNil())
	})

	It("does not install it again once it is installed", func() {
		Expect(os.MkdirAll(filepath.Dir(launcher()), 0o700)).To(Succeed())
		Expect(os.WriteFile(launcher(), scriptedSpy, 0o755)).To(Succeed())

		Expect(run()).To(Succeed())

		Expect(fetched).To(BeZero())
		Expect(launched).NotTo(BeNil())
	})

	DescribeTable("says why it could not install it, and starts nothing",
		func(arrange func(), reason types.GomegaMatcher) {
			arrange()

			Expect(run()).To(MatchError(reason))
			Expect(launched).To(BeNil())
		},
		Entry("when nobody is at the terminal to finish setting up", func() {
			interactive = false
		}, ContainSubstring("run shannon in a terminal once to finish setting up")),
		Entry("when its installer cannot be fetched", func() {
			installer.Close()
		}, ContainSubstring("/install")),
		Entry("when its installer is not there", func() {
			missing = true
		}, ContainSubstring("404")),
		Entry("when its installer is cut off on the way", func() {
			cutOff = true
		}, ContainSubstring("EOF")),
		Entry("when its installer's download never starts arriving", func() {
			neverAnswers = true
			DeferCleanup(cmd.GiveUpOnADownloadThatStopsArrivingFor(100 * time.Millisecond))
		}, ContainSubstring("stopped arriving")),
		Entry("when its installer's download stops arriving part-way", func() {
			stopsPartWay = true
			DeferCleanup(cmd.GiveUpOnADownloadThatStopsArrivingFor(100 * time.Millisecond))
		}, ContainSubstring("stopped arriving")),
		Entry("when a directory sits where its installer is saved", func() {
			Expect(os.MkdirAll(filepath.Join(home, ".shannon", "installer"), 0o700)).To(Succeed())
		}, ContainSubstring("installer")),
		Entry("when it has nowhere to keep what its installer prints", func() {
			if runtime.GOOS == "windows" {
				Skip("the Windows installer prints to the terminal")
			}
			GinkgoT().Setenv("TMPDIR", filepath.Join(home, "no-such-folder"))
		}, ContainSubstring("no-such-folder")),
		Entry("when the shell that runs its installer is not there", func() {
			Expect(os.Remove(shell)).To(Succeed())
		}, ContainSubstring(nameExecutable("shell"))),
		Entry("when its installer fails", func() {
			answerInstall(launcher(), 1)
		}, ContainSubstring("exit status 1")),
		Entry("when its installer finishes without installing it", func() {
			answerInstall(filepath.Join(home, "elsewhere"), 0)
		}, ContainSubstring("the agent's installer finished without installing it")),
	)
})
