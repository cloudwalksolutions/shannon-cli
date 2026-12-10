//go:build e2e

package e2e_test

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var openCommand = map[bool]string{true: "open", false: "xdg-open"}[runtime.GOOS == "darwin"]

func startSessionInNewProject(settings string, missingPrograms ...string) (session *terminal, repo string, dev *developer) {
	if runtime.GOOS == "windows" {
		Skip("no pseudo-terminal to drive on Windows")
	}
	dev = newSignedInDeveloperAt(panelsHome)
	Expect(os.MkdirAll(dev.locateAgentDir(), 0o700)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(dev.locateAgentDir(), "devloop.json"), []byte(settings), 0o600)).To(Succeed())
	Expect(os.RemoveAll(filepath.Join(dev.locateAgentDir(), "devloop-state.json"))).To(Succeed())
	GinkgoT().Setenv("TMUX", "")
	repo = createTestProject()
	dev.installGitHubAndLazygit()
	dev.installProgram(openCommand, spyBinary)
	for _, program := range missingPrograms {
		uninstallProgram(program)
	}
	dev.tools.setReplies("running")
	dev.env.Exec = buildTerminalExec(repo, &session)
	Expect(cmd.Run(nil, dev.env)).To(Succeed())
	Eventually(session.ReadOutput, packageInstallTimeout).Should(ContainSubstring("Warning: devloop config:"))
	Eventually(session.ReadOutput).Should(MatchRegexp(`PRs \d+ mine`))
	return session, repo, dev
}

func showPanelsWithTestsFocused(session *terminal) {
	Eventually(session.ReadAfterTyping(ctrlQ)).Should(ContainSubstring("● #9 Sign in with SSO"))
	Eventually(session.ReadAfterTyping(ctrlComma)).Should(showTestsFocused)
}

func showPanelsWithPRsFocused(session *terminal) {
	showPanelsWithTestsFocused(session)
	Eventually(session.ReadAfterTyping(nextPanel, nextPanel)).Should(showPRsFocused)
}

func writeGatedScript(repo string) {
	script := "sleep 300 &\necho $! > started-by-gated\necho started\nwhile [ ! -f released ]; do sleep 0.1; done\nkill $!\n"
	Expect(os.WriteFile(filepath.Join(repo, "gated.sh"), []byte(script), 0o600)).To(Succeed())
}

func findProcessStartedBy(program, repo string) *os.Process {
	GinkgoHelper()
	var pid int
	Eventually(func() error {
		pidFile, err := os.ReadFile(filepath.Join(repo, "started-by-"+program))
		if err != nil {
			return err
		}
		pid, err = strconv.Atoi(strings.TrimSpace(string(pidFile)))
		return err
	}).Should(Succeed())
	process, err := os.FindProcess(pid)
	Expect(err).NotTo(HaveOccurred())
	return process
}

func isStillRunning(process *os.Process) func() bool {
	return func() bool { return process.Signal(syscall.Signal(0)) == nil }
}

func releaseGatedScript(repo string) {
	Expect(os.WriteFile(filepath.Join(repo, "released"), nil, 0o600)).To(Succeed())
}

var _ = Describe("shannon's panels, from a session just started and the panels still hidden", Ordered, func() {
	var session *terminal

	BeforeAll(func() {
		session, _, _ = startSessionInNewProject(clashingKeySettings)
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("says which of your key settings clashes with a key the panels use", func() {
		Eventually(session.ReadOutput).Should(ContainSubstring("keys.mode (g) clashes with gg, which the panels use"))
	})

	It("says that this terminal cannot send Ctrl-comma, and what to press instead", func() {
		Eventually(session.ReadOutput).Should(ContainSubstring("This terminal does not send ctrl+,"))
	})

	It("sums up the tests, the programs, the PRs and the default branch's runs in the footer", func() {
		Eventually(session.ReadOutput).Should(MatchRegexp(`Tests · · Programs · · PRs \d+ mine · Runs ⠋ main`))
	})

	It("is connected to no provider but Shannon's own, whatever keys the machine running it holds", func() {
		Expect(session.ReadOutput()).NotTo(ContainSubstring("Also connected"))
	})

	It("has no extension's key clashing with another's", func() {
		Expect(session.ReadOutput()).NotTo(ContainSubstring("Extension shortcut conflict"))
	})
})

var _ = Describe("shannon's panels, floating over a session just started", Ordered, func() {
	var (
		session    *terminal
		dev        *developer
		savedState func() string
	)

	BeforeAll(func() {
		session, _, dev = startSessionInNewProject(devloopSettings)
		savedState = newFileReader(dev.locateAgentDir(), "devloop-state.json")
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("shows the PRs, the default branch's runs and the tests with Ctrl+Q", func() {
		Eventually(session.ReadAfterTyping(ctrlQ)).Should(SatisfyAll(
			ContainSubstring("● #9 Sign in with SSO"),
			ContainSubstring("Runs · main"),
			MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] ci`),
			ContainSubstring("· steady"),
		))
	})

	It("moves the keyboard to the panels with Ctrl-comma, which then show their keys", func() {
		Eventually(session.ReadAfterTyping(ctrlComma)).Should(showTestsFocused)
	})

	It("lists every key of the tests panel with ?, and closes the list with Escape", func() {
		Eventually(session.ReadAfterTyping("?")).Should(SatisfyAll(
			ContainSubstring("Tests keys"),
			ContainSubstring("back to the chat"),
		))
		Eventually(session.ReadAfterTyping(escape)).Should(showTestsFocused)
	})

	It("makes the panels wider, then narrower, remembering their width each time", func() {
		Eventually(session.ReadAfterTyping(wider)).Should(showTestsFocused)
		Eventually(savedState).Should(MatchJSON(`{"width": 40}`))
		Eventually(session.ReadAfterTyping(narrower)).Should(showTestsFocused)
		Eventually(savedState).Should(MatchJSON(`{"width": 35}`))
	})

	It("gives the runs the keyboard when the run is clicked, and goes back to the previous panel, the PRs", func() {
		Eventually(session.ReadAfterClicking(runCell)).Should(showRunsFocused)
		Eventually(session.ReadAfterTyping(previousPanel)).Should(showPRsFocused)
	})

	It("says lazygit ended with an error, and with which exit code, then gives the panels the screen back", func() {
		dev.installShellScript("lazygit", "exit 3")

		Eventually(session.ReadAfterTyping(openLazygit)).Should(SatisfyAll(
			ContainSubstring("lazygit exited with 3"),
			showPRsFocused,
		))
	})

	It("hands the screen to lazygit without printing the session onto the terminal first", func() {
		dev.installShellScript("lazygit", "printf 'lazygit-started'")
		output := session.ReadRawAfterTyping(openLazygit)
		Eventually(output).Should(ContainSubstring("lazygit-started"))

		entering, _, _ := strings.Cut(output(), "lazygit-started")
		Expect(entering).NotTo(ContainSubstring("\r\n"), "the session was printed on the way to lazygit")
		Eventually(func() string { return escapeCodes.ReplaceAllString(output(), "") }).Should(showPRsFocused)
	})

	It("says which signal stopped lazygit, then gives the panels the screen back", func() {
		dev.installShellScript("lazygit", "kill -KILL $$")

		Eventually(session.ReadAfterTyping(openLazygit)).Should(SatisfyAll(
			ContainSubstring("lazygit was stopped by SIGKILL"),
			showPRsFocused,
		))
	})

})

var _ = Describe("shannon's panels, shown with the PRs holding the keyboard: the PRs and the branch's runs", Ordered, func() {
	var (
		session *terminal
		dev     *developer
	)

	BeforeAll(func() {
		session, _, dev = startSessionInNewProject(devloopSettings)
		showPanelsWithPRsFocused(session)
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("opens the chosen PR with o", func() {
		session.Type("o")

		Eventually(dev.tools.readCalls).Should(ContainSubstring("gh pr view 9 --web\n"))
	})

	It("shows the chosen PR's runs, indented under it, with Enter", func() {
		Eventually(session.ReadAfterTyping(enter)).Should(MatchRegexp(`│ {5}[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] ci`))
	})

	It("watches the PR's running run until it ends, then rings the bell and says how it went", func() {
		Eventually(session.ReadAfterTyping(rowBelow, "w")).Should(ContainSubstring("ci · watching"))

		Eventually(session.ReadAfter(func() { dev.tools.setReplies("passed") })).Should(SatisfyAll(
			ContainSubstring("✓ ci"),
			ContainSubstring("Run ci passed on feature"),
			ContainSubstring("\x07"),
		))
	})

	It("shows the run's logs with f, and closes them with Escape", func() {
		Eventually(session.ReadAfterTyping("f")).Should(SatisfyAll(
			ContainSubstring("ci logs"),
			ContainSubstring("compiled in 4s"),
		))
		Eventually(session.ReadAfterTyping(escape)).Should(ContainSubstring("✓ ci"))
	})

	It("shows the run's logs again when the run is double-clicked", func() {
		Eventually(session.ReadAfterDoubleClicking(runCell)).Should(ContainSubstring("compiled in 4s"))
		Eventually(session.ReadAfterTyping(escape)).Should(showRunsFocused)
	})

	It("tells the agent a run's logs with t", func() {
		Eventually(session.ReadAfterTyping("f")).Should(ContainSubstring("done in 6s"))
		Eventually(session.ReadAfterTyping(tellAgent)).Should(ContainSubstring("Tell the agent"))

		session.Type(enter)

		Eventually(func() string { return dev.shannon.findMessage("ci logs:") }).Should(SatisfyAll(
			ContainSubstring("installing"),
			ContainSubstring("done in 6s"),
		))
		Eventually(session.ReadAfterTyping(escape)).Should(showRunsFocused)
	})

	It("tells the agent only the log lines dragged over", func() {
		Eventually(session.ReadAfterTyping("f")).Should(ContainSubstring("done in 6s"))
		session.Drag(secondLogLineCell, thirdLogLineCell)
		Eventually(session.ReadAfterTyping(tellAgent)).Should(ContainSubstring("Tell the agent"))

		session.Type(enter)

		Eventually(func() string { return dev.shannon.findMessage("ci logs, lines 2") }).Should(SatisfyAll(
			ContainSubstring("compiled in 4s"),
			ContainSubstring("done in 6s"),
			Not(ContainSubstring("installing")),
		))
		session.Click(secondLogLineCell)
		Eventually(session.ReadAfterTyping(escape)).Should(showRunsFocused)
	})

	It("watches two runs at once, and says how each of them ended", func() {
		setRunList := func(runs string) {
			dev.tools.setReplies("passed", spyReply{"Prefix": "run list", "Out": runs})
		}
		setRunList(formatLintAndDeployRuns(inProgress, inProgress))
		Eventually(session.ReadAfterTyping(refresh)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] deploy`))
		Eventually(session.ReadAfterTyping("w")).Should(ContainSubstring("lint · watching"))
		Eventually(session.ReadAfterTyping(rowBelow, "w")).Should(ContainSubstring("deploy · watching"))

		Eventually(session.ReadAfter(func() { setRunList(formatLintAndDeployRuns(succeeded, inProgress)) })).
			Should(ContainSubstring("Run lint passed on main"))
		Eventually(session.ReadAfter(func() { setRunList(formatLintAndDeployRuns(succeeded, failed)) })).
			Should(ContainSubstring("Run deploy failed on main"))
	})

	It("follows a watched run that newer runs push off its branch's list to its end, and says how it went", func() {
		dev.tools.setReplies("passed", spyReply{"Prefix": "run list", "Out": formatLintAndDeployRuns(inProgress, succeeded)})
		Eventually(session.ReadAfterTyping(refresh)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] lint`))
		Eventually(session.ReadAfterTyping(firstRow, "w")).Should(ContainSubstring("lint · watching"))

		pushLintOffList := func() {
			dev.tools.setReplies("passed",
				spyReply{"Prefix": "run list", "Out": "[" + formatGitHubRun(4, "deploy", succeeded) + "]"},
				spyReply{"Prefix": "run view 3 --json", "Out": formatGitHubRun(3, "lint", succeeded)},
			)
		}

		Eventually(session.ReadAfter(pushLintOffList)).Should(ContainSubstring("Run lint passed on main"))
	})

	It("shows, under a PR whose branch could not be listed, why", func() {
		dev.tools.setReplies("passed",
			spyReply{"Prefix": "pr list", "Out": prListWithGoneBranch},
			spyReply{"Prefix": "run list --branch gone", "Exit": 1},
		)
		Eventually(session.ReadAfterTyping(refresh, previousPanel)).Should(ContainSubstring("#7 Old work"))

		Eventually(session.ReadAfterTyping(lastRow, enter)).Should(MatchRegexp(`│ {5}gh exited with 1`))
	})

	It("hides the PRs panel with H and shows it again with S", func() {
		Eventually(session.ReadAfterTyping(hidePanel)).Should(showRunsFocused)

		Eventually(session.ReadAfterTyping(showPanels)).Should(ContainSubstring("╭─ PRs"))
	})
})

var _ = Describe("shannon's panels, shown with the tests holding the keyboard: the test runners", Ordered, func() {
	var (
		session     *terminal
		repo        string
		dev         *developer
		savedState  func() string
		runnersFile func() string
	)

	BeforeAll(func() {
		session, repo, dev = startSessionInNewProject(devloopSettings)
		savedState = newFileReader(dev.locateAgentDir(), "devloop-state.json")
		runnersFile = newFileReader(repo, filepath.Join(".shannon", "test-runners.yaml"))
		showPanelsWithTestsFocused(session)
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("moves to the last row of the tests and back to their first", func() {
		Eventually(session.ReadAfterTyping(lastRow)).Should(ContainSubstring("2/2"))
		Eventually(session.ReadAfterTyping(firstRow)).Should(ContainSubstring("1/2"))
	})

	It("chooses the runner that is clicked", func() {
		Eventually(session.ReadAfterClicking(secondRunnerCell)).Should(ContainSubstring("2/2"))
	})

	It("asks for a second double-click before it runs a runner that has no output yet", func() {
		Eventually(session.ReadAfterDoubleClicking(secondRunnerCell)).Should(ContainSubstring("Double click again to run"))
		Eventually(session.ReadAfterDoubleClicking(secondRunnerCell)).Should(MatchRegexp(`✗ broken +\d+\.\ds`))
	})

	It("runs every test runner with a", func() {
		Eventually(session.ReadAfterTyping("a")).Should(SatisfyAll(
			MatchRegexp(`✓ steady +\d+\.\ds`),
			MatchRegexp(`✗ broken +\d+\.\ds`),
		))
	})

	It("tells the agent a runner failed with t and enter", func() {
		dev.shannon.setFirstReply(doneReply)
		Eventually(session.ReadAfterTyping(lastRow, tellAgent)).Should(ContainSubstring("Test runner broken failed"))

		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("All done."))

		Expect(dev.shannon.readRequestBodies()).To(ContainSubstring("Test runner broken failed: false exited with 1"))
		Eventually(session.ReadAfterTyping(firstRow)).Should(ContainSubstring("1/2"))
	})

	It("holds a tell for the user's next message when they pick that", func() {
		before := len(dev.shannon.listRequests())
		Eventually(session.ReadAfterTyping(lastRow, tellAgent)).Should(ContainSubstring("Tell the agent"))
		Eventually(session.ReadAfterTyping("held for later", tab, tab)).Should(ContainSubstring("[next message]"))
		session.Type(enter, focusChat)

		Eventually(session.ReadAfterTyping("and now?", enter)).Should(ContainSubstring("and now?"))

		Eventually(dev.shannon.listRequests).Should(HaveLen(before + 1))
		Expect(fmt.Sprint(dev.shannon.listRequests()[before].body)).To(SatisfyAll(
			ContainSubstring("held for later"),
			ContainSubstring("and now?"),
		))
		Eventually(session.ReadAfterTyping(ctrlComma)).Should(showTestsFocused)
	})

	It("adds a runner with n from its name, its command with a quoted part and its folder, saves it to the project, and runs it", func() {
		Eventually(session.ReadAfterTyping("n")).Should(ContainSubstring("Runner's name"))
		Eventually(session.ReadAfterTyping("quick", enter)).Should(ContainSubstring("Command that quick runs"))
		Eventually(session.ReadAfterTyping(`sh -c "true && true"`, enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("· quick"))

		Expect(runnersFile()).To(SatisfyAll(HavePrefix("# how this project is checked\n"), ContainSubstring("name: quick\n")))
		Eventually(session.ReadAfterTyping("a")).Should(MatchRegexp(`✓ quick +\d+\.\ds`))
	})

	It("hands the terminal to lazygit and takes it back, the tests still holding the keyboard, and never runs the project's own command", func() {
		lazygitOutput := session.ReadAfterTyping(openLazygit)

		Eventually(dev.tools.readCalls).Should(ContainSubstring("\nlazygit\n"))
		Expect(filepath.Join(repo, "lazygit-hijacked")).NotTo(BeAnExistingFile())
		Eventually(lazygitOutput).Should(showTestsFocused)
		Eventually(session.ReadAfterTyping(wider)).Should(showTestsFocused)
		Eventually(savedState).Should(MatchJSON(`{"width": 40}`))
	})

	It("changes the chosen runner with e, each question holding what the runner has now", func() {
		session.Type(lastRow)

		Eventually(session.ReadAfterTyping("e")).Should(ContainSubstring("Runner's name"))
		Eventually(session.ReadAfterTyping("er", enter)).Should(ContainSubstring("Command that quicker runs"))
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("· quicker"))

		Expect(runnersFile()).To(ContainSubstring("name: quicker\n"))
	})

	It("renames the chosen runner with R", func() {
		Eventually(session.ReadAfterTyping(rename)).Should(ContainSubstring("New name for quicker"))

		Eventually(session.ReadAfterTyping("-unit", enter)).Should(ContainSubstring("· quicker-unit"))
		Expect(runnersFile()).To(ContainSubstring("name: quicker-unit\n"))
	})

	It("removes the chosen runner with d, once that is confirmed", func() {
		Eventually(session.ReadAfterTyping("d")).Should(ContainSubstring("Remove the runner quicker-unit?"))
		session.Type(enter)

		Eventually(runnersFile).ShouldNot(ContainSubstring("quick"))
	})

	It("stops a running runner with x, with what it had started, marking it stopped, and shows what it had printed with f", func() {
		writeGatedScript(repo)
		Eventually(session.ReadAfterTyping("n")).Should(ContainSubstring("Runner's name"))
		Eventually(session.ReadAfterTyping("gated", enter)).Should(ContainSubstring("Command that gated runs"))
		Eventually(session.ReadAfterTyping("sh gated.sh", enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("· gated"))
		Eventually(session.ReadAfterTyping(lastRow, enter)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] gated`))
		process := findProcessStartedBy("gated", repo)

		Eventually(session.ReadAfterTyping("x")).Should(ContainSubstring("■ gated"))
		Eventually(isStillRunning(process)).Should(BeFalse())
		Eventually(session.ReadAfterTyping("f")).Should(SatisfyAll(
			ContainSubstring("gated output"),
			ContainSubstring("started"),
		))
		Eventually(session.ReadAfterTyping(escape)).Should(ContainSubstring("■ gated"))
	})

	It("lets a runner finish after the panels are hidden with Ctrl+Q, its result arriving in the footer", func() {
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("Tests ⠋ 1 running"))
		session.Type(ctrlQ)

		Eventually(session.ReadAfter(func() { releaseGatedScript(repo) })).Should(MatchRegexp(`Tests \d+✓`))
	})

	It("leaves nothing a runner had started still running once shannon is quit with Ctrl+D", func() {
		Expect(os.Remove(filepath.Join(repo, "released"))).To(Succeed())
		Expect(os.Remove(filepath.Join(repo, "started-by-gated"))).To(Succeed())
		showPanelsWithTestsFocused(session)
		Eventually(session.ReadAfterTyping(lastRow, enter)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] gated`))
		process := findProcessStartedBy("gated", repo)
		Expect(isStillRunning(process)()).To(BeTrue())

		session.Type(ctrlQ, ctrlD)

		Eventually(isStillRunning(process)).Should(BeFalse())
	})
})

var _ = Describe("shannon's panels, shown with the tests holding the keyboard: the project's programs", Ordered, func() {
	var (
		session      *terminal
		repo         string
		dev          *developer
		programsFile func() string
	)

	BeforeAll(func() {
		session, repo, dev = startSessionInNewProject(devloopSettings)
		programsFile = newFileReader(repo, filepath.Join(".shannon", "programs.yaml"))
		showPanelsWithTestsFocused(session)
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("moves on past the tests to the programs, where a server whose port already answers is marked as running elsewhere", func() {
		Eventually(session.ReadAfterTyping(nextPanel)).Should(SatisfyAll(
			showProgramsFocused,
			MatchRegexp(`◌ db +runs elsewhere`),
		))
	})

	It("opens a server that answers on its port in the browser with o", func() {
		session.Type(rowBelow, "o")

		Eventually(dev.tools.readCalls).Should(MatchRegexp(`\n` + openCommand + ` http://localhost:\d+\n`))
		session.Type(firstRow)
	})

	It("starts the chosen server with Enter, and shows what it prints with f", func() {
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("● api"))

		Eventually(session.ReadAfterTyping("f")).Should(SatisfyAll(
			ContainSubstring("api output"),
			ContainSubstring("listening"),
		))
		Eventually(session.ReadAfterTyping(escape)).Should(showProgramsFocused)
	})

	It("stops it with x, with what it had started", func() {
		process := findProcessStartedBy("api", repo)

		Eventually(session.ReadAfterTyping("x")).Should(ContainSubstring("■ api"))

		Eventually(isStillRunning(process)).Should(BeFalse())
	})

	It("adds a job with n from what it is, its name, its command and its folder, saving it to the project's file beside what was there", func() {
		Eventually(session.ReadAfterTyping("n")).Should(ContainSubstring("A server or a job?"))
		Eventually(session.ReadAfterTyping("job", enter)).Should(ContainSubstring("Program's name"))
		Eventually(session.ReadAfterTyping("seed", enter)).Should(ContainSubstring("Command that seed runs"))
		Eventually(session.ReadAfterTyping("true", enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("· seed"))

		Expect(programsFile()).To(SatisfyAll(HavePrefix("# how this project runs\n"), ContainSubstring("name: seed\n")))
	})

	It("marks a job with T and tells the agent when it fails", func() {
		dev.shannon.setFirstReply(doneReply)
		Eventually(session.ReadAfterTyping(firstRow, rowBelow, rowBelow, rowBelow, rowBelow, autoTell)).
			Should(ContainSubstring("broken " + tellingMark))

		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("All done."))

		Expect(dev.shannon.readRequestBodies()).To(ContainSubstring("Job broken failed: false exited with 1"))
		Eventually(session.ReadAfterTyping(autoTell)).Should(MatchRegexp(`broken +job`))
		Eventually(session.ReadAfterTyping(focusChat)).Should(showChatFocused)
	})

	It("shows, with f, what the logs command of a server that returns once it is up prints", func() {
		Eventually(session.ReadAfterTyping(ctrlComma)).Should(showProgramsFocused)
		Eventually(session.ReadAfterTyping(firstRow, rowBelow, rowBelow, enter)).Should(ContainSubstring("● cache"))

		Eventually(session.ReadAfterTyping("f")).Should(SatisfyAll(
			ContainSubstring("cache output"),
			ContainSubstring("cache is ready"),
		))
		Eventually(session.ReadAfterTyping(escape)).Should(showProgramsFocused)
	})

	It("starts another copy of the chosen server with c, on the instance number it offers, up on the next port", func() {
		Eventually(session.ReadAfterTyping(firstRow, rowBelow, rowBelow, rowBelow, "c")).Should(ContainSubstring("Instance number for another web"))

		Eventually(session.ReadAfterTyping(enter)).Should(MatchRegexp(`● web #1 +server :\d+`))
	})

	It("lists a job written into the project's file from outside while the panels stay open", func() {
		programsWithLaterJob := strings.Replace(programsFile(), "jobs:\n", "jobs:\n  - name: later\n    command: [\"true\"]\n", 1)
		writeProgramsFile := func() {
			Expect(os.WriteFile(filepath.Join(repo, ".shannon", "programs.yaml"), []byte(programsWithLaterJob), 0o644)).To(Succeed())
		}

		Eventually(session.ReadAfter(writeProgramsFile)).Should(ContainSubstring("· later"))
	})

	It("keeps one row for a running server changed in the project's file from outside, marked as running an older definition", func() {
		changedCache := strings.Replace(programsFile(), "echo cache is ready", "echo cache is ready again", 1)
		writeProgramsFile := func() {
			Expect(os.WriteFile(filepath.Join(repo, ".shannon", "programs.yaml"), []byte(changedCache), 0o644)).To(Succeed())
		}

		Eventually(session.ReadAfter(writeProgramsFile)).Should(SatisfyAll(
			MatchRegexp(`● cache +server · older`),
			Not(ContainSubstring("· cache")),
		))
	})

	It("stops every server it had started once shannon is quit with Ctrl+D, the one with a command to stop it by that command", func() {
		Expect(os.Remove(filepath.Join(repo, "started-by-api"))).To(Succeed())
		Eventually(session.ReadAfterTyping(firstRow, enter)).Should(ContainSubstring("● api"))
		process := findProcessStartedBy("api", repo)

		session.Type(ctrlQ, ctrlD)

		Eventually(isStillRunning(process)).Should(BeFalse())
		Eventually(filepath.Join(repo, "cache-stopped")).Should(BeAnExistingFile())
	})
})

var _ = Describe("shannon's panels, shown with the PRs holding the keyboard on a machine without lazygit", Ordered, func() {
	var (
		session      *terminal
		settingsFile func() string
	)

	BeforeAll(func() {
		var dev *developer
		session, _, dev = startSessionInNewProject(devloopSettings, "lazygit")
		settingsFile = newFileReader(dev.locateAgentDir(), "devloop.json")
		showPanelsWithPRsFocused(session)
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("adds a PR scope with n from its name and its searches, shows it, and saves it to your own settings", func() {
		Eventually(session.ReadAfterTyping("n")).Should(ContainSubstring("New scope's name"))
		Eventually(session.ReadAfterTyping("team", enter)).Should(ContainSubstring("Searches of team"))
		Eventually(session.ReadAfterTyping("is:open", enter)).Should(ContainSubstring("PRs · team"))

		Expect(settingsFile()).To(ContainSubstring(`"team"`))
	})

	It("changes the shown scope's searches with e", func() {
		Eventually(session.ReadAfterTyping("e")).Should(ContainSubstring("Searches of team"))
		session.Type(" draft:false", enter)

		Eventually(settingsFile).Should(ContainSubstring("is:open draft:false"))
	})

	It("removes the shown scope with d, once that is confirmed, and goes back to the first scope", func() {
		Eventually(session.ReadAfterTyping("d")).Should(ContainSubstring("Remove the scope team?"))
		Eventually(session.ReadAfterTyping(enter)).Should(ContainSubstring("PRs · mine"))

		Expect(settingsFile()).NotTo(ContainSubstring("team"))
	})

	It("says lazygit could not start because it is not installed, then gives the panels the screen back", func() {
		Eventually(session.ReadAfterTyping(openLazygit)).Should(SatisfyAll(
			ContainSubstring("Couldn't start lazygit: spawn lazygit ENOENT"),
			showPRsFocused,
		))
	})
})

var _ = Describe("shannon's panels, side by side below the editor in a session just started", Ordered, func() {
	var (
		session    *terminal
		savedState func() string
	)

	BeforeAll(func() {
		horizontalSettings := strings.Replace(devloopSettings, `"poll"`, `"dock": {"mode": "horizontal"}, "poll"`, 1)
		var dev *developer
		session, _, dev = startSessionInNewProject(horizontalSettings)
		savedState = newFileReader(dev.locateAgentDir(), "devloop-state.json")
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("shows the panels with Ctrl+Q, each beside the last", func() {
		Eventually(session.ReadAfterTyping(ctrlQ)).Should(MatchRegexp(`╭─ Tests[^│╰]*╮\s*╭─ Programs[^│╰]*╮\s*╭─ PRs[^│╰]*╮\s*╭─ Runs`))
	})

	It("gives the runs the keyboard when the run in the last panel is clicked", func() {
		Eventually(session.ReadAfterClicking(runCellSideBySide)).Should(showRunsFocused)
	})

	It("goes back to the chat with Space, then back to the runs with Ctrl-comma", func() {
		Eventually(session.ReadAfterTyping(" ")).Should(showChatFocused)
		Eventually(session.ReadAfterTyping(ctrlComma)).Should(showRunsFocused)
	})

	It("moves back to the previous panel, the PRs, with the left arrow", func() {
		Eventually(session.ReadAfterTyping(leftArrow)).Should(showPRsFocused)
	})

	It("changes to the next mode, floating, where the PRs keep the keyboard, and remembers it", func() {
		Eventually(session.ReadAfterTyping(nextMode)).Should(showPRsFocused)
		Eventually(savedState).Should(MatchJSON(`{"mode": "float"}`))
	})

	It("changes to the next mode, vertical, remembers it, and moves on to the next panel, the runs, with the right arrow", func() {
		Eventually(session.ReadAfterTyping(nextMode)).Should(showPRsFocused)
		Eventually(savedState).Should(MatchJSON(`{"mode": "vertical"}`))
		Eventually(session.ReadAfterTyping(rightArrow)).Should(showRunsFocused)
	})
})
