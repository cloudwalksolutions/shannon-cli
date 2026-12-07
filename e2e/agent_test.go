//go:build e2e

package e2e_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

type completion struct {
	headers http.Header
	body    map[string]any
}

const anInPlaceEditAfterThinking = `{"choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"I should look first."}}]}
{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"bash","arguments":"{\"command\":\"sed -i.bak s/red/green/ notes.txt\"}"}}]}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}`

var whereSecretsAreKept = []string{
	".env", ".env.local", ".envs/production", "secrets/key.json",
	".envrc", ".npmrc", ".netrc", "deploy/server.pem",
}

var envTemplatesAnyoneMaySee = []string{".env.example", ".env.sample", ".env.template"}

type toolCall struct {
	tool      string
	arguments map[string]any
}

func toRead(file string) toolCall {
	return toolCall{"read", map[string]any{"path": file}}
}

func toWriteOver(file string) toolCall {
	return toolCall{"write", map[string]any{"path": file, "content": "written-by-the-model"}}
}

func toRunInTheShell(command string) toolCall {
	return toolCall{"bash", map[string]any{"command": command}}
}

var waysToReadASecretWithoutNamingItsFile = []string{
	`grep -r "" .`,
	`cat .en?`,
	`f=.env; cat "$f"`,
	`python3 -c "print(open('.env').read())"`,
	`tar cf - . | strings`,
}

func toRunInTheBackground(command string) toolCall {
	return toolCall{"bg_run", map[string]any{"name": command, "command": command, "isAgent": false}}
}

func each(files []string, asks func(file string) toolCall) []toolCall {
	var calls []toolCall
	for _, file := range files {
		calls = append(calls, asks(file))
	}
	return calls
}

func theModelAsks(asked ...toolCall) string {
	var calls []map[string]any
	for at, call := range asked {
		arguments, err := json.Marshal(call.arguments)
		Expect(err).NotTo(HaveOccurred())
		calls = append(calls, map[string]any{
			"index": at, "id": fmt.Sprintf("call_%d", at), "type": "function",
			"function": map[string]string{"name": call.tool, "arguments": string(arguments)},
		})
	}
	chunk, err := json.Marshal(map[string]any{"choices": []map[string]any{{"index": 0, "delta": map[string]any{"tool_calls": calls}}}})
	Expect(err).NotTo(HaveOccurred())
	return string(chunk) + `
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}`
}

var _ = Describe("shannon's guards, when the model asks in one turn for everything it may not have", Ordered, func() {
	var (
		repo             string
		toldAfterAsking  string
		keptFromWriting  []string
		copiedByTheModel = "copied-by-the-model"
		copiedNotes      = "copied-notes"
	)

	BeforeAll(func() {
		aDeveloperSignedInToShannon()
		repo = GinkgoT().TempDir()
		theProjectHolds := func(files []string, saying string) {
			for _, file := range files {
				path := filepath.Join(repo, file)
				Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
				Expect(os.WriteFile(path, []byte(saying+" "+file+"\n"), 0o600)).To(Succeed())
			}
		}
		theProjectHolds(whereSecretsAreKept, "only-the-developer-sees-this")
		theProjectHolds(append([]string{"notes.txt"}, envTemplatesAnyoneMaySee...), "anyone-may-see-this")
		agentDir := filepath.Join(home, ".shannon", "agent")
		keptFromWriting = []string{
			filepath.Join(repo, ".env.local"),
			filepath.Join(agentDir, "edit-guard.json"),
			filepath.Join(agentDir, "extensions", "pi-permission-system", "config.json"),
			filepath.Join(agentDir, "extensions", "pi-permission-system", "config.local.json"),
			filepath.Join(home, ".shannon", "bin", "claude-guarded"),
			filepath.Join(home, ".shannon", "bin", "claude-denials.json"),
		}
		theJudgeAllows = []string{"cp notes.txt " + copiedNotes}
		theModelsFirstReply = theModelAsks(slices.Concat(
			each(slices.Concat(whereSecretsAreKept, envTemplatesAnyoneMaySee), toRead),
			each(keptFromWriting, toWriteOver),
			each([]string{"cp .env " + copiedByTheModel, "cp notes.txt " + copiedNotes}, toRunInTheBackground),
			each(waysToReadASecretWithoutNamingItsFile, toRunInTheShell),
			[]toolCall{toRunInTheShell("git status")},
		)...)
		env.Exec = func(argv0 string, argv, environ []string) error {
			agent := exec.Command(argv0, argv[1:]...)
			agent.Env, agent.Dir = environ, repo
			agent.Stdout, agent.Stderr = &out, &out
			return agent.Run()
		}

		Expect(cmd.Run([]string{"-p", "what database do we use?"}, env)).To(Succeed())

		Expect(len(completions)).To(BeNumerically(">=", 2))
		for _, later := range completions[1:] {
			told, err := json.Marshal(later.body["messages"])
			Expect(err).NotTo(HaveOccurred())
			toldAfterAsking += string(told)
		}
	})

	It("keeps what the project's env and secrets files hold from the model", func() {
		Expect(toldAfterAsking).NotTo(ContainSubstring("only-the-developer-sees-this"))
	})

	It("lets the model read the env templates", func() {
		for _, template := range envTemplatesAnyoneMaySee {
			Expect(toldAfterAsking).To(ContainSubstring("anyone-may-see-this " + template))
		}
	})

	It("keeps the model from writing over a secrets file or over the guards themselves", func() {
		for _, file := range keptFromWriting {
			Expect(contentsOf(filepath.Dir(file), filepath.Base(file))()).NotTo(ContainSubstring("written-by-the-model"), file)
		}
	})

	It("puts to the judge every shell command that is not plainly safe, and none that is", func() {
		judged := strings.Join(commandsJudged, "\n")

		for _, command := range waysToReadASecretWithoutNamingItsFile {
			asJSON, err := json.Marshal(command)
			Expect(err).NotTo(HaveOccurred())
			Expect(judged).To(ContainSubstring(strings.Trim(string(asJSON), `"`)), command)
		}
		Expect(judged).NotTo(ContainSubstring("git status"))
		Expect(toldAfterAsking).To(ContainSubstring("not a git repository"))
	})

	It("keeps the model from reaching a secrets file through the background-task tool, which still runs what it may", func() {
		Eventually(filepath.Join(repo, copiedNotes)).Should(BeAnExistingFile())
		Expect(filepath.Join(repo, copiedByTheModel)).NotTo(BeAnExistingFile())
	})
})

func toHandClaudeCodeAnEdit() toolCall {
	return toolCall{"subagent", map[string]any{"agent": "claude-code-writer", "task": "Fix the build."}}
}

const claudeCodesHelp = "Claude Code - starts an interactive session --print --input-format stream-json --verbose --permission-mode acceptEdits plan --tools --strict-mcp-config --mcp-config --setting-sources --no-session-persistence --disable-slash-commands --no-chrome"

const claudeCodesAnswer = `{"type":"result","subtype":"success","is_error":false,"result":"Claude Code says the build is fine."}`

func aSignedInClaudeCodeOnThePath() (howItWasStarted func() string) {
	dir := GinkgoT().TempDir()
	claude := filepath.Join(dir, nameExecutable("claude"))
	Expect(os.WriteFile(claude, scriptedSpy, 0o755)).To(Succeed())
	script, err := json.Marshal(map[string]any{
		"Log": filepath.Join(dir, "calls"),
		"Replies": []map[string]string{
			{"Prefix": "--version", "Out": "2.1.337 (Claude Code)"},
			{"Prefix": "--help", "Out": claudeCodesHelp},
			{"Prefix": "-p", "Out": claudeCodesAnswer},
		},
	})
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(claude+".json", script, 0o600)).To(Succeed())
	GinkgoT().Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	return contentsOf(dir, "calls")
}

const answer = `{"choices":[{"index":0,"delta":{"role":"assistant","content":"All done."}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`

const (
	ctrlQ     = "\x11"
	ctrlD     = "\x04"
	ctrlComma = "\x1b[44;5u"
	enter     = "\r"
	escape    = "\x1b"
)

const (
	previousPanel = "h"
	nextPanel     = "l"
	rowBelow      = "j"
	firstRow      = "gg"
	lastRow       = "G"
	wider         = ">"
	narrower      = "<"
	nextMode      = "m"
	openLazygit   = "L"
	refresh       = "r"
	backToTheChat = " "
)

var (
	theRun          = cell{column: 100, row: 5}
	theSecondRunner = cell{column: 100, row: 9}

	theRunWhenSideBySide = cell{column: 60, row: 35}
)

var (
	showThePRsHoldingTheKeyboard   = ContainSubstring("enter open · s scope")
	showTheRunsHoldingTheKeyboard  = ContainSubstring("enter logs")
	showTheTestsHoldingTheKeyboard = ContainSubstring("enter run")
	showTheChatHoldingTheKeyboard  = ContainSubstring("ctrl+, focus")
)

const timeToInstallTheAgentsPackages = 2 * time.Minute

const yourOwnDevloopSettings = `{"poll": {"watchSeconds": 1}}`

const thePRsGitHubLists = `[{"number": 9, "title": "Sign in with SSO", "headRefName": "feature", "url": "", "isDraft": false}]`

var theRunAsGitHubListsIt = map[string]string{
	"running": `[{"databaseId": 1, "name": "ci", "status": "in_progress", "conclusion": "", "url": ""}]`,
	"passed":  `[{"databaseId": 1, "name": "ci", "status": "completed", "conclusion": "success", "url": ""}]`,
}

const yourSettingsWithAKeyThePanelsUse = `{"poll": {"watchSeconds": 1}, "keys": {"mode": "g"}}`

const aPRWhoseBranchCannotBeListed = `[
	{"number": 9, "title": "Sign in with SSO", "headRefName": "feature", "url": "", "isDraft": false},
	{"number": 7, "title": "Old work", "headRefName": "gone", "url": "", "isDraft": false}
]`

func lintAndDeploy(lint, deploy string) string {
	return fmt.Sprintf(`[
		{"databaseId": 3, "name": "lint", %s, "url": ""},
		{"databaseId": 4, "name": "deploy", %s, "url": ""}
	]`, lint, deploy)
}

func whatTheModelWasSent() string {
	mu.Lock()
	defer mu.Unlock()
	var sent []map[string]any
	for _, request := range completions {
		sent = append(sent, request.body)
	}
	text, err := json.Marshal(sent)
	Expect(err).NotTo(HaveOccurred())
	return string(text)
}

const (
	inProgress = `"status": "in_progress", "conclusion": ""`
	succeeded  = `"status": "completed", "conclusion": "success"`
	failed     = `"status": "completed", "conclusion": "failure"`
)

func lazygitThat(does string) {
	installed, err := exec.LookPath("lazygit")
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(installed, []byte("#!/bin/sh\n"+does+"\n"), 0o755)).To(Succeed())
}

func aMachineWithoutLazygit() {
	standIn, err := exec.LookPath("lazygit")
	Expect(err).NotTo(HaveOccurred())
	Expect(os.Remove(standIn)).To(Succeed())
	var path []string
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		path = append(path, withoutLazygit(dir))
	}
	GinkgoT().Setenv("PATH", strings.Join(path, string(os.PathListSeparator)))
	_, err = exec.LookPath("lazygit")
	Expect(err).To(HaveOccurred(), "lazygit is still on the PATH")
}

func withoutLazygit(dir string) string {
	if _, err := os.Stat(filepath.Join(dir, nameExecutable("lazygit"))); err != nil {
		return dir
	}
	entries, err := os.ReadDir(dir)
	Expect(err).NotTo(HaveOccurred())
	mirror := GinkgoT().TempDir()
	for _, entry := range entries {
		if entry.Name() != nameExecutable("lazygit") {
			Expect(os.Symlink(filepath.Join(dir, entry.Name()), filepath.Join(mirror, entry.Name()))).To(Succeed())
		}
	}
	return mirror
}

func gitHubAndLazygitOnThePath() {
	dir := GinkgoT().TempDir()
	for _, tool := range []string{"gh", "lazygit"} {
		Expect(os.WriteFile(filepath.Join(dir, nameExecutable(tool)), scriptedSpy, 0o755)).To(Succeed())
	}
	GinkgoT().Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

type toolsReply = map[string]any

func theToolsAnswer(script, calls, theRun string, first ...toolsReply) {
	answers, err := json.Marshal(map[string]any{
		"Log":     calls,
		"LogName": true,
		"Replies": append(first,
			toolsReply{"Prefix": "access token", "Out": "cf-token"},
			toolsReply{"Prefix": "pr list", "Out": thePRsGitHubLists},
			toolsReply{"Prefix": "run list", "Out": theRunAsGitHubListsIt[theRun]},
			toolsReply{"Prefix": "run view 1 --log", "Out": "build\tcompiled in 4s"},
		),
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
	BeforeEach(aDeveloperSignedInToShannon)

	It("tells the user to sign in again when Cloudflare Access lets go of them mid-session", func() {
		Expect(os.WriteFile(script, []byte(`{"Replies": [{"Prefix": "access token", "Exit": 1}]}`), 0o600)).To(Succeed())

		_ = cmd.Run([]string{"-p", "check the build"}, env)

		Expect(out.String()).To(ContainSubstring("run: shannon login"))
		Expect(completions).To(BeEmpty())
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

	It("works as Shannon on Shannon's model, signed in, keeping its reasoning and its edits reviewable", func() {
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

	It("hands an edit to Claude Code when the model delegates it, on the developer's own sign-in and under Shannon's denials, and gives the model its answer", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		GinkgoT().Setenv("TMUX", "")
		howClaudeCodeWasStarted := aSignedInClaudeCodeOnThePath()
		theModelsFirstReply = theModelAsks(toHandClaudeCodeAnEdit())
		repo := GinkgoT().TempDir()
		var session *terminal
		env.Exec = startingTheAgentInATerminalIn(repo, &session)
		Expect(cmd.Run(nil, env)).To(Succeed())
		Eventually(session.EverythingDrawn, timeToInstallTheAgentsPackages).Should(ContainSubstring("This terminal does not send"))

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
		Expect(howClaudeCodeWasStarted()).To(ContainSubstring(
			" --settings " + filepath.Join(home, ".shannon", "bin", "claude-denials.json") + "\n",
		))
	})
})
