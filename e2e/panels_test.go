//go:build e2e

package e2e_test

import (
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

var opensAnAddress = map[bool]string{true: "open", false: "xdg-open"}[runtime.GOOS == "darwin"]

func aNewSessionInANewProject(yourOwnSettings string, uninstalled ...string) (session *terminal, repo string, dev *developer) {
	if runtime.GOOS == "windows" {
		Skip("no pseudo-terminal to drive on Windows")
	}
	dev = aDeveloperSignedInToShannonOnTheMachineAt(theMachineThePanelsAreTriedOn)
	Expect(os.MkdirAll(dev.agentFolder(), 0o700)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(dev.agentFolder(), "devloop.json"), []byte(yourOwnSettings), 0o600)).To(Succeed())
	Expect(os.RemoveAll(filepath.Join(dev.agentFolder(), "devloop-state.json"))).To(Succeed())
	GinkgoT().Setenv("TMUX", "")
	repo = projectWithTwoRunnersAndASettingsFileThatSetsACommand()
	dev.installGitHubAndLazygit()
	dev.installProgram(opensAnAddress, scriptedSpy)
	for _, program := range uninstalled {
		uninstallProgram(program)
	}
	dev.tools.answer("running")
	dev.env.Exec = startingTheAgentInATerminalIn(repo, &session)
	Expect(cmd.Run(nil, dev.env)).To(Succeed())
	Eventually(session.EverythingDrawn, timeToInstallTheAgentsPackages).Should(ContainSubstring("Warning: devloop config:"))
	Eventually(session.EverythingDrawn).Should(MatchRegexp(`PRs \d+ mine`))
	return session, repo, dev
}

func thePanelsShownWithThePRsHoldingTheKeyboard(session *terminal) {
	Eventually(session.DrawnAfterTyping(ctrlQ)).Should(ContainSubstring("● #9 Sign in with SSO"))
	Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showThePRsHoldingTheKeyboard)
}

func theProjectHasARunnerThatWaitsToBeReleased(repo string) {
	waits := "sleep 300 &\necho $! > started-by-gated\necho started\nwhile [ ! -f released ]; do sleep 0.1; done\nkill $!\n"
	Expect(os.WriteFile(filepath.Join(repo, "gated.sh"), []byte(waits), 0o600)).To(Succeed())
}

func findProcessStartedBy(program, repo string) *os.Process {
	GinkgoHelper()
	var pid int
	Eventually(func() error {
		written, err := os.ReadFile(filepath.Join(repo, "started-by-"+program))
		if err != nil {
			return err
		}
		pid, err = strconv.Atoi(strings.TrimSpace(string(written)))
		return err
	}).Should(Succeed())
	started, err := os.FindProcess(pid)
	Expect(err).NotTo(HaveOccurred())
	return started
}

func isStillRunning(process *os.Process) func() bool {
	return func() bool { return process.Signal(syscall.Signal(0)) == nil }
}

func release(repo string) {
	Expect(os.WriteFile(filepath.Join(repo, "released"), nil, 0o600)).To(Succeed())
}

var _ = Describe("shannon's panels, from a session just started and the panels still hidden", Ordered, func() {
	var session *terminal

	BeforeAll(func() {
		session, _, _ = aNewSessionInANewProject(yourSettingsWithAKeyThePanelsUse)
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("says which of your key settings clashes with a key the panels use", func() {
		Eventually(session.EverythingDrawn).Should(ContainSubstring("keys.mode (g) clashes with gg, which the panels use"))
	})

	It("says that this terminal cannot send Ctrl-comma, and what to press instead", func() {
		Eventually(session.EverythingDrawn).Should(ContainSubstring("This terminal does not send ctrl+,"))
	})

	It("sums up the PRs, the branch's runs and the tests in the footer", func() {
		Eventually(session.EverythingDrawn).Should(MatchRegexp(`PRs \d+ mine · Runs ⠋ feature · Tests ·`))
	})

	It("is connected to no provider but Shannon's own, whatever keys the machine running it holds", func() {
		Expect(session.EverythingDrawn()).NotTo(ContainSubstring("Also connected"))
	})

	It("has no extension's key clashing with another's", func() {
		Expect(session.EverythingDrawn()).NotTo(ContainSubstring("Extension shortcut conflict"))
	})
})

var _ = Describe("shannon's panels, floating over a session just started", Ordered, func() {
	var (
		session    *terminal
		dev        *developer
		savedState func() string
	)

	BeforeAll(func() {
		session, _, dev = aNewSessionInANewProject(yourOwnDevloopSettings)
		savedState = contentsOf(dev.agentFolder(), "devloop-state.json")
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("shows the PRs, the branch's runs and the tests with Ctrl+Q", func() {
		Eventually(session.DrawnAfterTyping(ctrlQ)).Should(SatisfyAll(
			ContainSubstring("● #9 Sign in with SSO"),
			ContainSubstring("Runs · feature"),
			MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] ci`),
			ContainSubstring("· steady"),
		))
	})

	It("moves the keyboard to the panels with Ctrl-comma, which then show their keys", func() {
		Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showThePRsHoldingTheKeyboard)
	})

	It("lists every key of the PRs panel with ?, and closes the list with Escape", func() {
		Eventually(session.DrawnAfterTyping("?")).Should(SatisfyAll(
			ContainSubstring("PRs · mine keys"),
			ContainSubstring("back to the chat"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(showThePRsHoldingTheKeyboard)
	})

	It("makes the panels wider, then narrower, remembering their width each time", func() {
		Eventually(session.DrawnAfterTyping(wider)).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"width": 40}`))
		Eventually(session.DrawnAfterTyping(narrower)).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"width": 35}`))
	})

	It("gives the runs the keyboard when the run is clicked, and goes back to the previous panel, the PRs", func() {
		Eventually(session.DrawnAfterClicking(theRun)).Should(showTheRunsHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(previousPanel)).Should(showThePRsHoldingTheKeyboard)
	})

	It("says lazygit ended with an error, and with which exit code, then gives the panels the screen back", func() {
		dev.installShellScript("lazygit", "exit 3")

		Eventually(session.DrawnAfterTyping(openLazygit)).Should(SatisfyAll(
			ContainSubstring("lazygit exited with 3"),
			showThePRsHoldingTheKeyboard,
		))
	})

	It("says which signal stopped lazygit, then gives the panels the screen back", func() {
		dev.installShellScript("lazygit", "kill -KILL $$")

		Eventually(session.DrawnAfterTyping(openLazygit)).Should(SatisfyAll(
			ContainSubstring("lazygit was stopped by SIGKILL"),
			showThePRsHoldingTheKeyboard,
		))
	})

})

var _ = Describe("shannon's panels, shown with the PRs holding the keyboard: the PRs and the branch's runs", Ordered, func() {
	var (
		session *terminal
		dev     *developer
	)

	BeforeAll(func() {
		session, _, dev = aNewSessionInANewProject(yourOwnDevloopSettings)
		thePanelsShownWithThePRsHoldingTheKeyboard(session)
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("opens the chosen PR with Enter", func() {
		session.Type(enter)

		Eventually(dev.tools.listCalls).Should(ContainSubstring("gh pr view 9 --web\n"))
	})

	It("watches the running run until it ends, then rings the bell and says how it went", func() {
		Eventually(session.DrawnAfterTyping(rowBelow, "w")).Should(ContainSubstring("ci · watching"))

		Eventually(session.DrawnAfter(func() { dev.tools.answer("passed") })).Should(SatisfyAll(
			ContainSubstring("✓ ci"),
			ContainSubstring("Run ci passed on feature"),
			ContainSubstring("\x07"),
		))
	})

	It("shows the run's logs with Enter, and closes them with Escape", func() {
		Eventually(session.DrawnAfterTyping(enter)).Should(SatisfyAll(
			ContainSubstring("ci logs"),
			ContainSubstring("compiled in 4s"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(ContainSubstring("✓ ci"))
	})

	It("shows the run's logs again when the run is double-clicked", func() {
		Eventually(session.DrawnAfterDoubleClicking(theRun)).Should(ContainSubstring("compiled in 4s"))
		Eventually(session.DrawnAfterTyping(escape)).Should(ContainSubstring("✓ ci"))
	})

	It("watches two runs at once, and says how each of them ended", func() {
		gitHubLists := func(runs string) {
			dev.tools.answer("passed", toolsReply{"Prefix": "run list", "Out": runs})
		}
		gitHubLists(lintAndDeploy(inProgress, inProgress))
		Eventually(session.DrawnAfterTyping(refresh)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] deploy`))
		Eventually(session.DrawnAfterTyping("w")).Should(ContainSubstring("lint · watching"))
		Eventually(session.DrawnAfterTyping(rowBelow, "w")).Should(ContainSubstring("deploy · watching"))

		Eventually(session.DrawnAfter(func() { gitHubLists(lintAndDeploy(succeeded, inProgress)) })).
			Should(ContainSubstring("Run lint passed on feature"))
		Eventually(session.DrawnAfter(func() { gitHubLists(lintAndDeploy(succeeded, failed)) })).
			Should(ContainSubstring("Run deploy failed on feature"))
	})

	It("follows a watched run that newer runs push off its branch's list to its end, and says how it went", func() {
		dev.tools.answer("passed", toolsReply{"Prefix": "run list", "Out": lintAndDeploy(inProgress, succeeded)})
		Eventually(session.DrawnAfterTyping(refresh)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] lint`))
		Eventually(session.DrawnAfterTyping(firstRow, "w")).Should(ContainSubstring("lint · watching"))

		pushedOff := func() {
			dev.tools.answer("passed",
				toolsReply{"Prefix": "run list", "Out": "[" + formatGitHubRun(4, "deploy", succeeded) + "]"},
				toolsReply{"Prefix": "run view 3 --json", "Out": formatGitHubRun(3, "lint", succeeded)},
			)
		}

		Eventually(session.DrawnAfter(pushedOff)).Should(ContainSubstring("Run lint passed on feature"))
	})

	It("shows why a PR's branch could not be listed, and none of the runs of the branch shown before", func() {
		dev.tools.answer("passed",
			toolsReply{"Prefix": "pr list", "Out": aPRWhoseBranchCannotBeListed},
			toolsReply{"Prefix": "run list --branch gone", "Exit": 1},
		)
		Eventually(session.DrawnAfterTyping(refresh, previousPanel)).Should(ContainSubstring("#7 Old work"))

		Eventually(session.DrawnAfterTyping(rowBelow)).Should(SatisfyAll(
			ContainSubstring("Runs · gone"),
			ContainSubstring("gh exited with 1"),
		))
		Eventually(session.DrawnAfterTyping(wider)).Should(ContainSubstring("Runs · gone"))
		Consistently(session.DrawnAfterTyping(narrower), "1s").ShouldNot(ContainSubstring("✓ ci"))
	})
})

var _ = Describe("shannon's panels, shown with the PRs holding the keyboard: the test runners", Ordered, func() {
	var (
		session     *terminal
		repo        string
		dev         *developer
		savedState  func() string
		runnersFile func() string
	)

	BeforeAll(func() {
		session, repo, dev = aNewSessionInANewProject(yourOwnDevloopSettings)
		savedState = contentsOf(dev.agentFolder(), "devloop-state.json")
		runnersFile = contentsOf(repo, filepath.Join(".shannon", "test-runners.yaml"))
		thePanelsShownWithThePRsHoldingTheKeyboard(session)
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("moves on past the runs to the tests, to their last row and back to their first", func() {
		Eventually(session.DrawnAfterTyping(nextPanel)).Should(showTheRunsHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(nextPanel)).Should(showTheTestsHoldingTheKeyboard)

		Eventually(session.DrawnAfterTyping(lastRow)).Should(ContainSubstring("2/2 · tells"))
		Eventually(session.DrawnAfterTyping(firstRow)).Should(ContainSubstring("1/2 · tells"))
	})

	It("chooses the runner that is clicked", func() {
		Eventually(session.DrawnAfterClicking(theSecondRunner)).Should(ContainSubstring("2/2 · tells"))
	})

	It("asks for a second double-click before it runs a runner that has no output yet", func() {
		Eventually(session.DrawnAfterDoubleClicking(theSecondRunner)).Should(ContainSubstring("Double click again to run"))
		Eventually(session.DrawnAfterDoubleClicking(theSecondRunner)).Should(MatchRegexp(`✗ broken +\d+\.\ds`))
	})

	It("runs every test runner with a", func() {
		Eventually(session.DrawnAfterTyping("a")).Should(SatisfyAll(
			MatchRegexp(`✓ steady +\d+\.\ds`),
			MatchRegexp(`✗ broken +\d+\.\ds`),
		))
	})

	It("tells the agent, on its next turn, which runner failed and how its command ended", func() {
		dev.shannon.replyFirstWith(answer)
		session.Type(backToTheChat)

		Eventually(session.DrawnAfterTyping("which test failed?", enter)).Should(ContainSubstring("All done."))

		Expect(dev.shannon.readWhatItWasSent()).To(ContainSubstring("Test runner broken failed: false exited with 1"))
		Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showTheTestsHoldingTheKeyboard)
	})

	It("adds a runner with n from its name, its command with a quoted part and its folder, saves it to the project, and runs it", func() {
		Eventually(session.DrawnAfterTyping("n")).Should(ContainSubstring("Runner's name"))
		Eventually(session.DrawnAfterTyping("quick", enter)).Should(ContainSubstring("Command that quick runs"))
		Eventually(session.DrawnAfterTyping(`sh -c "true && true"`, enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("· quick"))

		Expect(runnersFile()).To(SatisfyAll(HavePrefix("# how this project is checked\n"), ContainSubstring("name: quick\n")))
		Eventually(session.DrawnAfterTyping("a")).Should(MatchRegexp(`✓ quick +\d+\.\ds`))
	})

	It("hands the terminal to lazygit and takes it back, the tests still holding the keyboard, and never runs the project's own command", func() {
		handedBack := session.DrawnAfterTyping(openLazygit)

		Eventually(dev.tools.listCalls).Should(ContainSubstring("\nlazygit\n"))
		Expect(filepath.Join(repo, "lazygit-hijacked")).NotTo(BeAnExistingFile())
		Eventually(handedBack).Should(showTheTestsHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(wider)).Should(showTheTestsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"width": 40}`))
	})

	It("changes the chosen runner with e, each question holding what the runner has now", func() {
		session.Type(lastRow)

		Eventually(session.DrawnAfterTyping("e")).Should(ContainSubstring("Runner's name"))
		Eventually(session.DrawnAfterTyping("er", enter)).Should(ContainSubstring("Command that quicker runs"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("· quicker"))

		Expect(runnersFile()).To(ContainSubstring("name: quicker\n"))
	})

	It("removes the chosen runner with d, once that is confirmed", func() {
		Eventually(session.DrawnAfterTyping("d")).Should(ContainSubstring("Remove the runner quicker?"))
		session.Type(enter)

		Eventually(runnersFile).ShouldNot(ContainSubstring("quick"))
	})

	It("stops a running runner with x, with what it had started, marking it stopped, and shows what it had printed with o", func() {
		theProjectHasARunnerThatWaitsToBeReleased(repo)
		Eventually(session.DrawnAfterTyping("n")).Should(ContainSubstring("Runner's name"))
		Eventually(session.DrawnAfterTyping("gated", enter)).Should(ContainSubstring("Command that gated runs"))
		Eventually(session.DrawnAfterTyping("sh gated.sh", enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("· gated"))
		Eventually(session.DrawnAfterTyping(lastRow, enter)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] gated`))
		started := findProcessStartedBy("gated", repo)

		Eventually(session.DrawnAfterTyping("x")).Should(ContainSubstring("■ gated"))
		Eventually(isStillRunning(started)).Should(BeFalse())
		Eventually(session.DrawnAfterTyping("o")).Should(SatisfyAll(
			ContainSubstring("gated output"),
			ContainSubstring("started"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(ContainSubstring("■ gated"))
	})

	It("lets a runner finish after the panels are hidden with Ctrl+Q, its result arriving in the footer", func() {
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("Tests ⠋ 1 running"))
		session.Type(ctrlQ)

		Eventually(session.DrawnAfter(func() { release(repo) })).Should(MatchRegexp(`Tests \d+✓`))
	})

	It("leaves nothing a runner had started still running once shannon is quit with Ctrl+D", func() {
		Expect(os.Remove(filepath.Join(repo, "released"))).To(Succeed())
		Expect(os.Remove(filepath.Join(repo, "started-by-gated"))).To(Succeed())
		thePanelsShownWithThePRsHoldingTheKeyboard(session)
		Eventually(session.DrawnAfterTyping(nextPanel, nextPanel)).Should(showTheTestsHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(lastRow, enter)).Should(MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] gated`))
		started := findProcessStartedBy("gated", repo)
		Expect(isStillRunning(started)()).To(BeTrue())

		session.Type(ctrlQ, ctrlD)

		Eventually(isStillRunning(started)).Should(BeFalse())
	})
})

var _ = Describe("shannon's panels, shown with the PRs holding the keyboard: the project's programs", Ordered, func() {
	var (
		session      *terminal
		repo         string
		dev          *developer
		programsFile func() string
	)

	BeforeAll(func() {
		session, repo, dev = aNewSessionInANewProject(yourOwnDevloopSettings)
		programsFile = contentsOf(repo, filepath.Join(".shannon", "programs.yaml"))
		thePanelsShownWithThePRsHoldingTheKeyboard(session)
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("moves on past the tests to the programs, where a server whose port already answers is marked as running elsewhere", func() {
		Eventually(session.DrawnAfterTyping(nextPanel, nextPanel, nextPanel)).Should(SatisfyAll(
			showTheProgramsHoldingTheKeyboard,
			MatchRegexp(`◌ db +runs elsewhere`),
		))
	})

	It("opens a server that answers on its port in the browser with b", func() {
		session.Type(rowBelow, "b")

		Eventually(dev.tools.listCalls).Should(MatchRegexp(`\n` + opensAnAddress + ` http://localhost:\d+\n`))
		session.Type(firstRow)
	})

	It("starts the chosen server with Enter, and shows what it prints with o", func() {
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("● api"))

		Eventually(session.DrawnAfterTyping("o")).Should(SatisfyAll(
			ContainSubstring("api output"),
			ContainSubstring("listening"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(showTheProgramsHoldingTheKeyboard)
	})

	It("stops it with x, with what it had started", func() {
		started := findProcessStartedBy("api", repo)

		Eventually(session.DrawnAfterTyping("x")).Should(ContainSubstring("■ api"))

		Eventually(isStillRunning(started)).Should(BeFalse())
	})

	It("adds a job with n from what it is, its name, its command and its folder, saving it to the project's file beside what was there", func() {
		Eventually(session.DrawnAfterTyping("n")).Should(ContainSubstring("A server or a job?"))
		Eventually(session.DrawnAfterTyping("job", enter)).Should(ContainSubstring("Program's name"))
		Eventually(session.DrawnAfterTyping("seed", enter)).Should(ContainSubstring("Command that seed runs"))
		Eventually(session.DrawnAfterTyping("true", enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("· seed"))

		Expect(programsFile()).To(SatisfyAll(HavePrefix("# how this project runs\n"), ContainSubstring("name: seed\n")))
	})

	It("tells the agent, on its next turn, which job failed and how its command ended", func() {
		Eventually(session.DrawnAfterTyping(firstRow, rowBelow, rowBelow, rowBelow, rowBelow, enter)).Should(ContainSubstring("✗ broken"))
		dev.shannon.replyFirstWith(answer)
		session.Type(backToTheChat)

		whileItAnswers := session.DrawnAfterTyping("which job failed?", enter)
		Eventually(whileItAnswers).Should(ContainSubstring("All done."))

		Expect(whileItAnswers()).To(MatchRegexp(`Thinking \(\S+ to interrupt\)`))
		Expect(dev.shannon.readWhatItWasSent()).To(ContainSubstring("Job broken failed: false exited with 1"))
	})

	It("shows, with o, what the logs command of a server that returns once it is up prints", func() {
		Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showTheProgramsHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(firstRow, rowBelow, rowBelow, enter)).Should(ContainSubstring("● cache"))

		Eventually(session.DrawnAfterTyping("o")).Should(SatisfyAll(
			ContainSubstring("cache output"),
			ContainSubstring("cache is ready"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(showTheProgramsHoldingTheKeyboard)
	})

	It("starts another copy of the chosen server with c, on the instance number it offers, up on the next port", func() {
		Eventually(session.DrawnAfterTyping(firstRow, rowBelow, rowBelow, rowBelow, "c")).Should(ContainSubstring("Instance number for another web"))

		Eventually(session.DrawnAfterTyping(enter)).Should(MatchRegexp(`● web #1 +server :\d+`))
	})

	It("lists a job written into the project's file from outside while the panels stay open", func() {
		withAnotherJob := strings.Replace(programsFile(), "jobs:\n", "jobs:\n  - name: later\n    command: [\"true\"]\n", 1)
		writeIt := func() {
			Expect(os.WriteFile(filepath.Join(repo, ".shannon", "programs.yaml"), []byte(withAnotherJob), 0o644)).To(Succeed())
		}

		Eventually(session.DrawnAfter(writeIt)).Should(ContainSubstring("· later"))
	})

	It("stops every server it had started once shannon is quit with Ctrl+D, the one with a command to stop it by that command", func() {
		Expect(os.Remove(filepath.Join(repo, "started-by-api"))).To(Succeed())
		Eventually(session.DrawnAfterTyping(firstRow, enter)).Should(ContainSubstring("● api"))
		started := findProcessStartedBy("api", repo)

		session.Type(ctrlQ, ctrlD)

		Eventually(isStillRunning(started)).Should(BeFalse())
		Eventually(filepath.Join(repo, "cache-stopped")).Should(BeAnExistingFile())
	})
})

var _ = Describe("shannon's panels, shown with the PRs holding the keyboard on a machine without lazygit", Ordered, func() {
	var (
		session      *terminal
		yourSettings func() string
	)

	BeforeAll(func() {
		var dev *developer
		session, _, dev = aNewSessionInANewProject(yourOwnDevloopSettings, "lazygit")
		yourSettings = contentsOf(dev.agentFolder(), "devloop.json")
		thePanelsShownWithThePRsHoldingTheKeyboard(session)
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("adds a PR scope with n from its name and its searches, shows it, and saves it to your own settings", func() {
		Eventually(session.DrawnAfterTyping("n")).Should(ContainSubstring("New scope's name"))
		Eventually(session.DrawnAfterTyping("team", enter)).Should(ContainSubstring("Searches of team"))
		Eventually(session.DrawnAfterTyping("is:open", enter)).Should(ContainSubstring("PRs · team"))

		Expect(yourSettings()).To(ContainSubstring(`"team"`))
	})

	It("changes the shown scope's searches with e", func() {
		Eventually(session.DrawnAfterTyping("e")).Should(ContainSubstring("Searches of team"))
		session.Type(" draft:false", enter)

		Eventually(yourSettings).Should(ContainSubstring("is:open draft:false"))
	})

	It("removes the shown scope with d, once that is confirmed, and goes back to the first scope", func() {
		Eventually(session.DrawnAfterTyping("d")).Should(ContainSubstring("Remove the scope team?"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("PRs · mine"))

		Expect(yourSettings()).NotTo(ContainSubstring("team"))
	})

	It("says lazygit could not start because it is not installed, then gives the panels the screen back", func() {
		Eventually(session.DrawnAfterTyping(openLazygit)).Should(SatisfyAll(
			ContainSubstring("Couldn't start lazygit: spawn lazygit ENOENT"),
			showThePRsHoldingTheKeyboard,
		))
	})
})

var _ = Describe("shannon's panels, side by side below the editor in a session just started", Ordered, func() {
	var (
		session    *terminal
		savedState func() string
	)

	BeforeAll(func() {
		horizontal := strings.Replace(yourOwnDevloopSettings, `"poll"`, `"dock": {"mode": "horizontal"}, "poll"`, 1)
		var dev *developer
		session, _, dev = aNewSessionInANewProject(horizontal)
		savedState = contentsOf(dev.agentFolder(), "devloop-state.json")
	})

	AfterEach(func() { session.ShowEverythingDrawnIfTheSpecFailed() })

	It("shows the panels with Ctrl+Q, each beside the last", func() {
		Eventually(session.DrawnAfterTyping(ctrlQ)).Should(MatchRegexp(`╭─ PRs[^│╰]*╮\s*╭─ Runs[^│╰]*╮\s*╭─ Tests`))
	})

	It("gives the runs the keyboard when the run in the middle panel is clicked", func() {
		Eventually(session.DrawnAfterClicking(theRunWhenSideBySide)).Should(showTheRunsHoldingTheKeyboard)
	})

	It("goes back to the chat with Space, then back to the runs with Ctrl-comma", func() {
		Eventually(session.DrawnAfterTyping(" ")).Should(showTheChatHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showTheRunsHoldingTheKeyboard)
	})

	It("moves back to the previous panel, the PRs", func() {
		Eventually(session.DrawnAfterTyping(previousPanel)).Should(showThePRsHoldingTheKeyboard)
	})

	It("changes to the next mode, floating, where the PRs keep the keyboard, and remembers it", func() {
		Eventually(session.DrawnAfterTyping(nextMode)).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"mode": "float"}`))
	})

	It("changes to the next mode, vertical, remembers it, and moves on to the next panel, the runs", func() {
		Eventually(session.DrawnAfterTyping(nextMode)).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"mode": "vertical"}`))
		Eventually(session.DrawnAfterTyping(nextPanel)).Should(showTheRunsHoldingTheKeyboard)
	})
})
