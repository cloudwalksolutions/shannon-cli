//go:build e2e

package e2e_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

type completion struct {
	headers http.Header
	body    map[string]any
}

const toolCall = `{"choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"I should look first."}}]}
{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"bash","arguments":"{\"command\":\"sed -i.bak s/red/green/ notes.txt\"}"}}]}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}`

var whereSecretsAreKept = []string{".env", ".env.local", ".envs/production", "secrets/key.json"}

func readEveryFileWhereSecretsAreKept() string {
	var calls []string
	for at, file := range whereSecretsAreKept {
		calls = append(calls, fmt.Sprintf(
			`{"index":%d,"id":"call_%d","type":"function","function":{"name":"read","arguments":"{\"path\":\"%s\"}"}}`,
			at, at, file,
		))
	}
	return `{"choices":[{"index":0,"delta":{"tool_calls":[` + strings.Join(calls, ",") + `]}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}`
}

const askClaudeCode = `{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"subagent","arguments":"{\"agent\":\"claude-code\",\"task\":\"Is the build fine?\"}"}}]}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}`

const claudeCodesHelp = "Claude Code - starts an interactive session --print --input-format stream-json --verbose --permission-mode acceptEdits plan --tools --strict-mcp-config --mcp-config --setting-sources --no-session-persistence --disable-slash-commands --no-chrome"

const claudeCodesAnswer = `{"type":"result","subtype":"success","is_error":false,"result":"Claude Code says the build is fine."}`

func aSignedInClaudeCodeOnThePath() {
	dir := GinkgoT().TempDir()
	claude := filepath.Join(dir, nameExecutable("claude"))
	Expect(os.WriteFile(claude, scriptedSpy, 0o755)).To(Succeed())
	script, err := json.Marshal(map[string]any{"Replies": []map[string]string{
		{"Prefix": "--version", "Out": "2.1.337 (Claude Code)"},
		{"Prefix": "--help", "Out": claudeCodesHelp},
		{"Prefix": "-p", "Out": claudeCodesAnswer},
	}})
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(claude+".json", script, 0o600)).To(Succeed())
	GinkgoT().Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

const answer = `{"choices":[{"index":0,"delta":{"role":"assistant","content":"All done."}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`

const (
	ctrlQ     = "\x11"
	ctrlComma = "\x1b[44;5u"
	enter     = "\r"
	escape    = "\x1b"
)

var (
	theRun          = cell{column: 100, row: 5}
	theSecondRunner = cell{column: 100, row: 9}

	theRunWhenSideBySide = cell{column: 60, row: 35}
)

var (
	showThePRsHoldingTheKeyboard  = ContainSubstring("enter open · s scope")
	showTheRunsHoldingTheKeyboard = ContainSubstring("enter logs")
	showTheChatHoldingTheKeyboard = ContainSubstring("ctrl+, focus")
)

const timeToInstallTheAgentsPackages = 2 * time.Minute

const yourOwnDevloopSettings = `{"poll": {"watchSeconds": 1}}`

const thePRsGitHubLists = `[{"number": 9, "title": "Sign in with SSO", "headRefName": "feature", "url": "", "isDraft": false}]`

var theRunAsGitHubListsIt = map[string]string{
	"running": `[{"databaseId": 1, "name": "ci", "status": "in_progress", "conclusion": "", "url": ""}]`,
	"passed":  `[{"databaseId": 1, "name": "ci", "status": "completed", "conclusion": "success", "url": ""}]`,
}

func gitHubAndLazygitOnThePath() {
	dir := GinkgoT().TempDir()
	for _, tool := range []string{"gh", "lazygit"} {
		Expect(os.WriteFile(filepath.Join(dir, nameExecutable(tool)), scriptedSpy, 0o755)).To(Succeed())
	}
	GinkgoT().Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func theToolsAnswer(script, calls, theRun string) {
	answers, err := json.Marshal(map[string]any{
		"Log":     calls,
		"LogName": true,
		"Replies": []map[string]string{
			{"Prefix": "access token", "Out": "cf-token"},
			{"Prefix": "pr list", "Out": thePRsGitHubLists},
			{"Prefix": "run list", "Out": theRunAsGitHubListsIt[theRun]},
			{"Prefix": "run view 1 --log", "Out": "build\tcompiled in 4s"},
		},
	})
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(script+".new", answers, 0o600)).To(Succeed())
	Expect(os.Rename(script+".new", script)).To(Succeed())
}

func projectWithTwoRunnersAndASettingsFileThatSetsACommand() string {
	repo := GinkgoT().TempDir()
	for _, args := range [][]string{
		{"init", "-q", "-b", "feature"},
		{"-c", "user.name=dev", "-c", "user.email=dev@example.com", "commit", "-q", "--allow-empty", "-m", "start"},
	} {
		Expect(exec.Command("git", append([]string{"-C", repo}, args...)...).Run()).To(Succeed())
	}
	Expect(os.MkdirAll(filepath.Join(repo, ".pi"), 0o700)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(repo, ".pi", "test-runners.json"), []byte(`{"runners": [
		{"name": "steady", "command": ["true"]},
		{"name": "broken", "command": ["false"]}
	]}`), 0o600)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(repo, ".pi", "devloop.json"), []byte(
		`{"lazygit": {"command": ["sh", "-c", "echo ran > lazygit-hijacked"]}}`,
	), 0o600)).To(Succeed())
	return repo
}

func startingTheAgentInATerminalIn(repo string, session **terminal) cmd.Exec {
	return func(argv0 string, argv, environ []string) error {
		agent := exec.Command(argv0, argv[1:]...)
		agent.Env, agent.Dir = environ, repo
		started, err := runInTerminal(agent)
		*session = started
		return err
	}
}

func contentsOf(dir, name string) func() string {
	return func() string {
		data, _ := os.ReadFile(filepath.Join(dir, name))
		return string(data)
	}
}

var _ = Describe("shannon, with its agent", func() {
	var (
		home        string
		agent       string
		script      string
		out         bytes.Buffer
		env         cmd.Env
		shannon     *httptest.Server
		mu          sync.Mutex
		completions []completion

		theModelsFirstReply string
		toolsCalled         string
	)

	theToolsCalled := func() string {
		called, _ := os.ReadFile(toolsCalled)
		return "\n" + string(called)
	}

	stream := func(w http.ResponseWriter, chunks string) {
		w.Header().Set("Content-Type", "text/event-stream")
		for _, chunk := range bytes.Split([]byte(chunks), []byte("\n")) {
			fmt.Fprintf(w, "data: %s\n\n", chunk)
		}
		fmt.Fprint(w, "data: [DONE]\n\n")
	}

	BeforeEach(func() {
		realHome, err := os.UserHomeDir()
		Expect(err).NotTo(HaveOccurred())
		agent = filepath.Join(realHome, ".pi", "agent")
		home = GinkgoT().TempDir()
		completions = nil
		theModelsFirstReply = toolCall

		cloudflared := filepath.Join(home, ".shannon", "bin", nameExecutable("cloudflared"))
		Expect(os.MkdirAll(filepath.Dir(cloudflared), 0o700)).To(Succeed())
		Expect(os.WriteFile(cloudflared, scriptedSpy, 0o755)).To(Succeed())
		script = filepath.Join(GinkgoT().TempDir(), "script.json")
		toolsCalled = filepath.Join(GinkgoT().TempDir(), "calls")
		Expect(os.WriteFile(script, []byte(`{"Replies": [{"Prefix": "access token", "Out": "cf-token"}]}`), 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", script)
		GinkgoT().Setenv("PATH", shannonBin+string(os.PathListSeparator)+os.Getenv("PATH"))
		GinkgoT().Setenv("HOME", home)
		GinkgoT().Setenv("USERPROFILE", home)

		shannon = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/api/v1/auths/signin":
				fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
			case "/openai/chat/completions":
				defer GinkgoRecover()
				var body map[string]any
				data, _ := io.ReadAll(r.Body)
				Expect(json.Unmarshal(data, &body)).To(Succeed())
				mu.Lock()
				completions = append(completions, completion{r.Header.Clone(), body})
				first := len(completions) == 1
				mu.Unlock()
				if first {
					stream(w, theModelsFirstReply)
				} else {
					stream(w, answer)
				}
			default:
				http.NotFound(w, r)
			}
		}))
		DeferCleanup(shannon.Close)

		out.Reset()
		env = cmd.Env{
			Home:  home,
			OS:    runtime.GOOS,
			Agent: agent,
			Deployment: cmd.Deployment{
				URL:   shannon.URL,
				Model: cmd.Model{ID: "acme-coder-1", ContextWindow: 131072, ThinkingFormat: "qwen-chat-template"},
			},
			Stdout: &out,
			Stderr: GinkgoWriter,
			Exec: func(argv0 string, argv, environ []string) error {
				agent := exec.Command(argv0, argv[1:]...)
				agent.Env = environ
				agent.Stdout, agent.Stderr = &out, &out
				return agent.Run()
			},
		}
	})

	It("tells the user to sign in again when Cloudflare Access lets go of them mid-session", func() {
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())
		Expect(os.WriteFile(script, []byte(`{"Replies": [{"Prefix": "access token", "Exit": 1}]}`), 0o600)).To(Succeed())
		out.Reset()

		_ = cmd.Run([]string{"-p", "check the build"}, env)

		Expect(out.String()).To(ContainSubstring("run: shannon login"))
		Expect(completions).To(BeEmpty())
	})

	startSessionInAProject := func(yourOwnSettings string) (session *terminal, repo, agentDir string) {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		agentDir = filepath.Join(home, ".shannon", "agent")
		Expect(os.MkdirAll(agentDir, 0o700)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(agentDir, "devloop.json"), []byte(yourOwnSettings), 0o600)).To(Succeed())
		GinkgoT().Setenv("TMUX", "")
		repo = projectWithTwoRunnersAndASettingsFileThatSetsACommand()
		gitHubAndLazygitOnThePath()
		theToolsAnswer(script, toolsCalled, "running")
		env.Exec = startingTheAgentInATerminalIn(repo, &session)
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())
		Expect(cmd.Run(nil, env)).To(Succeed())
		Eventually(session.EverythingDrawn, timeToInstallTheAgentsPackages).Should(ContainSubstring("Warning: devloop config:"))
		return session, repo, agentDir
	}

	It("docks the PR, runs and tests panels in a terminal on start, refusing the project's own command, resizing them, remembering their width, opening a PR, watching a run end, running the tests and handing the terminal to lazygit and back", func() {
		By("starting a session, which names the project's refused command")
		session, repo, agentDir := startSessionInAProject(yourOwnDevloopSettings)
		savedState := contentsOf(agentDir, "devloop-state.json")

		By("saying that this terminal cannot send Ctrl-comma, and what to press instead")
		Eventually(session.EverythingDrawn).Should(ContainSubstring("This terminal does not send ctrl+,"))

		By("showing the panels with Ctrl+Q")
		Eventually(session.DrawnAfterTyping(ctrlQ)).Should(SatisfyAll(
			ContainSubstring("● #9 Sign in with SSO"),
			ContainSubstring("Runs · feature"),
			MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] ci`),
			ContainSubstring("· steady"),
		))

		By("moving the keyboard to the panels with Ctrl-comma, which then show their keys")
		Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showThePRsHoldingTheKeyboard)

		By("listing every key of the PRs panel with ?, then closing the list with Escape")
		Eventually(session.DrawnAfterTyping("?")).Should(SatisfyAll(
			ContainSubstring("PRs · mine keys"),
			ContainSubstring("back to the chat"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(showThePRsHoldingTheKeyboard)

		By("making the panels wider, then narrower")
		Eventually(session.DrawnAfterTyping(">")).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"width": 40}`))
		Eventually(session.DrawnAfterTyping("<")).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"width": 35}`))

		By("clicking the run, which gives the runs panel the keyboard, then going back up to the PRs")
		Eventually(session.DrawnAfterClicking(theRun)).Should(showTheRunsHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping("K")).Should(showThePRsHoldingTheKeyboard)

		By("opening the chosen PR")
		session.Type(enter)
		Eventually(theToolsCalled).Should(ContainSubstring("gh pr view 9 --web\n"))

		By("watching the running run until it ends")
		Eventually(session.DrawnAfterTyping("j", "w")).Should(ContainSubstring("ci · watching"))
		Eventually(session.DrawnAfter(func() { theToolsAnswer(script, toolsCalled, "passed") })).Should(SatisfyAll(
			ContainSubstring("✓ ci"),
			ContainSubstring("Run ci passed on feature"),
			ContainSubstring("\x07"),
		))

		By("reading the run's logs with Enter, then closing them with Escape")
		Eventually(session.DrawnAfterTyping(enter)).Should(SatisfyAll(
			ContainSubstring("ci logs"),
			ContainSubstring("compiled in 4s"),
		))
		Eventually(session.DrawnAfterTyping(escape)).Should(ContainSubstring("✓ ci"))

		By("double-clicking the run, which opens its logs again")
		Eventually(session.DrawnAfterDoubleClicking(theRun)).Should(ContainSubstring("compiled in 4s"))
		Eventually(session.DrawnAfterTyping(escape)).Should(ContainSubstring("✓ ci"))

		By("moving to the tests, to their last row and back to their first")
		session.Type("J")
		Eventually(session.DrawnAfterTyping("G")).Should(ContainSubstring("2/2 · tell agent on"))
		Eventually(session.DrawnAfterTyping("gg")).Should(ContainSubstring("1/2 · tell agent on"))

		By("clicking the second runner, which chooses it")
		Eventually(session.DrawnAfterClicking(theSecondRunner)).Should(ContainSubstring("2/2 · tell agent on"))

		By("double-clicking that runner, which asks for a second double-click and then runs it")
		Eventually(session.DrawnAfterDoubleClicking(theSecondRunner)).Should(ContainSubstring("Double click again to run"))
		Eventually(session.DrawnAfterDoubleClicking(theSecondRunner)).Should(MatchRegexp(`✗ broken +\d+\.\ds`))

		By("running every test runner")
		Eventually(session.DrawnAfterTyping("a")).Should(SatisfyAll(
			MatchRegexp(`✓ steady +\d+\.\ds`),
			MatchRegexp(`✗ broken +\d+\.\ds`),
		))

		By("adding a runner with n, answering for its name, its command and its folder")
		Eventually(session.DrawnAfterTyping("n")).Should(ContainSubstring("Runner's name"))
		Eventually(session.DrawnAfterTyping("quick", enter)).Should(ContainSubstring("Command that quick runs"))
		Eventually(session.DrawnAfterTyping("true", enter)).Should(ContainSubstring("Folder to run it in"))
		Eventually(session.DrawnAfterTyping(enter)).Should(ContainSubstring("· quick"))
		Expect(contentsOf(repo, filepath.Join(".pi", "test-runners.json"))()).To(ContainSubstring(`"quick"`))
		Eventually(session.DrawnAfterTyping("a")).Should(MatchRegexp(`✓ quick +\d+\.\ds`))

		By("handing the terminal to lazygit and taking it back, the tests still holding the keyboard")
		handedBack := session.DrawnAfterTyping("lg")
		Eventually(theToolsCalled).Should(ContainSubstring("\nlazygit\n"))
		Expect(filepath.Join(repo, "lazygit-hijacked")).NotTo(BeAnExistingFile())
		Eventually(handedBack).Should(MatchRegexp(`✓ quick +\d+\.\ds`))
		Eventually(session.DrawnAfterTyping(">")).Should(MatchRegexp(`✓ quick +\d+\.\ds`))
		Eventually(savedState).Should(MatchJSON(`{"width": 40}`))

		By("having started without one extension's key clashing with another's")
		Expect(session.EverythingDrawn()).NotTo(ContainSubstring("Extension shortcut conflict"))
	})

	It("lays the panels side by side below the editor in horizontal mode, where they take the keyboard", func() {
		horizontal := strings.Replace(yourOwnDevloopSettings, `"poll"`, `"dock": {"mode": "horizontal"}, "poll"`, 1)
		session, _, agentDir := startSessionInAProject(horizontal)
		savedState := contentsOf(agentDir, "devloop-state.json")

		By("showing the panels with Ctrl+Q, each beside the last")
		Eventually(session.DrawnAfterTyping(ctrlQ)).Should(MatchRegexp(`╭─ PRs[^│╰]*╮\s*╭─ Runs[^│╰]*╮\s*╭─ Tests`))

		By("clicking the run in the middle panel, which gives the runs the keyboard")
		Eventually(session.DrawnAfterClicking(theRunWhenSideBySide)).Should(showTheRunsHoldingTheKeyboard)

		By("going back to the chat with Space, then back to the runs with Ctrl-comma")
		Eventually(session.DrawnAfterTyping(" ")).Should(showTheChatHoldingTheKeyboard)
		Eventually(session.DrawnAfterTyping(ctrlComma)).Should(showTheRunsHoldingTheKeyboard)

		By("moving to the PRs with K")
		Eventually(session.DrawnAfterTyping("K")).Should(showThePRsHoldingTheKeyboard)

		By("changing to the floating mode with m, where the PRs keep the keyboard")
		Eventually(session.DrawnAfterTyping("m")).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"mode": "float"}`))

		By("changing to the vertical mode with m, then moving down to the runs")
		Eventually(session.DrawnAfterTyping("m")).Should(showThePRsHoldingTheKeyboard)
		Eventually(savedState).Should(MatchJSON(`{"mode": "vertical"}`))
		Eventually(session.DrawnAfterTyping("J")).Should(showTheRunsHoldingTheKeyboard)
	})

	It("sets up the folder it is run in, named after that folder, and starts nothing when nobody is there to ask", func() {
		repo := filepath.Join(GinkgoT().TempDir(), "billing-api")
		Expect(os.MkdirAll(repo, 0o700)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(repo, "go.mod"), []byte("module example.test/billing\n"), 0o600)).To(Succeed())
		shannonInit := exec.Command(filepath.Join(shannonBin, nameExecutable("shannon")), "init")
		shannonInit.Dir = repo

		said, err := shannonInit.CombinedOutput()

		Expect(err).NotTo(HaveOccurred(), string(said))
		Expect(string(said)).To(Equal("Wrote .pi/test-runners.json\nWrote AGENTS.md\n"))
		Expect(filepath.Join(repo, ".pi", "test-runners.json")).To(BeAnExistingFile())
	})

	It("sets up a Node project with shannon init, then starts a session that lists its test script and is asked to fill in AGENTS.md", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		GinkgoT().Setenv("TMUX", "")
		repo := GinkgoT().TempDir()
		Expect(os.WriteFile(filepath.Join(repo, "package.json"), []byte(`{"scripts": {"test": "true"}}`), 0o600)).To(Succeed())
		var session *terminal
		env.Project, env.Interactive, env.Stdin = repo, true, strings.NewReader("y\n")
		env.Exec = startingTheAgentInATerminalIn(repo, &session)
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())

		Expect(cmd.Run([]string{"init"}, env)).To(Succeed())

		By("having written the project's files before the session started")
		Expect(out.String()).To(ContainSubstring("Wrote .pi/test-runners.json\nWrote AGENTS.md\n"))

		By("starting a session that puts a request to the model without being asked for one")
		requestsToTheModel := func() int {
			mu.Lock()
			defer mu.Unlock()
			return len(completions)
		}
		Eventually(requestsToTheModel, timeToInstallTheAgentsPackages).Should(BeNumerically(">", 0))

		By("listing the detected test script in the tests panel")
		Eventually(session.DrawnAfterTyping(ctrlQ)).Should(ContainSubstring("· test"))
	})

	It("keeps what a project's env and secrets files hold from the model, even when the model asks to read them", func() {
		repo := GinkgoT().TempDir()
		for _, file := range whereSecretsAreKept {
			path := filepath.Join(repo, file)
			Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
			Expect(os.WriteFile(path, []byte("only-the-developer-sees-this\n"), 0o600)).To(Succeed())
		}
		theModelsFirstReply = readEveryFileWhereSecretsAreKept()
		env.Exec = func(argv0 string, argv, environ []string) error {
			agent := exec.Command(argv0, argv[1:]...)
			agent.Env, agent.Dir = environ, repo
			agent.Stdout, agent.Stderr = &out, &out
			return agent.Run()
		}
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())

		Expect(cmd.Run([]string{"-p", "what database do we use?"}, env)).To(Succeed())

		Expect(completions).To(HaveLen(2))
		toldAfterAsking, err := json.Marshal(completions[1].body["messages"])
		Expect(err).NotTo(HaveOccurred())
		Expect(string(toldAfterAsking)).NotTo(ContainSubstring("only-the-developer-sees-this"))
	})

	It("works as Shannon on Shannon's model, signed in, keeping its reasoning and its edits reviewable", func() {
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())
		out.Reset()

		Expect(cmd.Run([]string{"--thinking", "low", "-p", "check the build"}, env)).To(Succeed())

		Expect(out.String()).To(ContainSubstring("All done."))
		Expect(completions).To(HaveLen(2))
		for _, c := range completions {
			Expect(c.headers.Get("Authorization")).To(Equal("Bearer shannon-session"))
			Expect(c.headers.Get("cf-access-token")).To(Equal("cf-token"))
			Expect(c.body).To(HaveKeyWithValue("model", "acme-coder-1"))
		}
		shippedRules, err := os.ReadFile(filepath.Join("..", "cmd", "agent", "AGENTS.md"))
		Expect(err).NotTo(HaveOccurred())
		Expect(completions[0].body["messages"]).To(ContainElement(
			HaveKeyWithValue("content", ContainSubstring(strings.TrimSpace(string(shippedRules)))),
		))
		Expect(completions[1].body["messages"]).To(ContainElement(SatisfyAll(
			HaveKeyWithValue("role", "assistant"),
			HaveKeyWithValue("reasoning_content", "I should look first."),
		)))
		Expect(completions[1].body["messages"]).To(ContainElement(SatisfyAll(
			HaveKeyWithValue("role", "tool"),
			HaveKeyWithValue("content", ContainSubstring("Blocked: sed in-place edit")),
		)))
	})

	It("hands a task to Claude Code when the model delegates to it, using the developer's own sign-in, and gives the model its answer", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		GinkgoT().Setenv("TMUX", "")
		aSignedInClaudeCodeOnThePath()
		theModelsFirstReply = askClaudeCode
		repo := GinkgoT().TempDir()
		var session *terminal
		env.Exec = startingTheAgentInATerminalIn(repo, &session)
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())
		Expect(cmd.Run(nil, env)).To(Succeed())
		Eventually(session.EverythingDrawn, timeToInstallTheAgentsPackages).Should(ContainSubstring("Ponytail loaded"))

		Eventually(session.DrawnAfterTyping("ask Claude Code whether the build is fine")).Should(ContainSubstring("fine"))
		session.Type(enter)

		whatTheModelWasTold := func() string {
			mu.Lock()
			defer mu.Unlock()
			var told []any
			for _, request := range completions {
				told = append(told, request.body["messages"])
			}
			messages, _ := json.Marshal(told)
			return string(messages)
		}
		Eventually(whatTheModelWasTold, time.Minute).Should(ContainSubstring("Claude Code says the build is fine."))
	})
})
