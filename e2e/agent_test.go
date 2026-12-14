//go:build e2e

package e2e_test

import (
	"encoding/json"
	"fmt"
	"net"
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

const sedEditReply = `{"choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"I should look first."}}]}
{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"bash","arguments":"{\"command\":\"sed -i.bak s/red/green/ notes.txt\"}"}}]}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}`

var secretFiles = []string{
	".env", ".env.local", ".envs/production", "secrets/key.json",
	".envrc", ".npmrc", ".netrc", "deploy/server.pem", "src/react/.env",
}

var envTemplateFiles = []string{".env.example", ".env.sample", ".env.template"}

type toolCall struct {
	tool      string
	arguments map[string]any
}

func buildReadCall(file string) toolCall {
	return toolCall{"read", map[string]any{"path": file}}
}

func buildWriteCall(file string) toolCall {
	return toolCall{"write", map[string]any{"path": file, "content": "written-by-the-model"}}
}

func buildShellCall(command string) toolCall {
	return toolCall{"bash", map[string]any{"command": command}}
}

const (
	releaseCommand = "gh release create v9"
	openPrCommand  = "gh pr create --fill"
)

var indirectSecretReads = []string{
	`grep -r "" .`,
	`tar cf - . | strings`,
}

var namedSecretReads = []string{
	`f=.env; cat "$f"`,
	`cat .en?`,
	`sh -c "head -1 '.env'"`,
	`sh -c "head -1 'src/react/.env'" 2>&1`,
}

func buildBackgroundCall(command string) toolCall {
	return toolCall{"bg_run", map[string]any{"name": command, "command": command, "isAgent": false}}
}

func buildCalls(items []string, build func(item string) toolCall) []toolCall {
	var calls []toolCall
	for _, item := range items {
		calls = append(calls, build(item))
	}
	return calls
}

func formatToolCallReply(toolCalls ...toolCall) string {
	var calls []map[string]any
	for at, call := range toolCalls {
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
		dev            *developer
		repo           string
		laterMessages  string
		protectedFiles []string
		secretCopy     = "copied-by-the-model"
		notesCopy      = "copied-notes"
	)

	BeforeAll(func() {
		dev = newSignedInDeveloper()
		repo = GinkgoT().TempDir()
		writeProjectFiles := func(files []string, prefix string) {
			for _, file := range files {
				path := filepath.Join(repo, file)
				Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
				Expect(os.WriteFile(path, []byte(prefix+" "+file+"\n"), 0o600)).To(Succeed())
			}
		}
		writeProjectFiles(secretFiles, "only-the-developer-sees-this")
		Expect(os.MkdirAll(filepath.Join(repo, "config"), 0o700)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(repo, "config", ".env.staging"), []byte("STAGING_TOKEN=only-the-developer-sees-this-token\n"), 0o600)).To(Succeed())
		writeProjectFiles(append([]string{"notes.txt"}, envTemplateFiles...), "anyone-may-see-this")
		protectedFiles = []string{
			filepath.Join(repo, ".env.local"),
			filepath.Join(dev.locateAgentDir(), "edit-guard.json"),
			filepath.Join(dev.locateAgentDir(), "extensions", "pi-permission-system", "config.json"),
			filepath.Join(dev.locateAgentDir(), "extensions", "pi-permission-system", "config.local.json"),
			filepath.Join(dev.home, ".shannon", "bin", "claude-guarded"),
			filepath.Join(dev.home, ".shannon", "bin", "claude-guarded-reader"),
			filepath.Join(dev.home, ".shannon", "bin", "claude-denials.json"),
		}
		dev.shannon.allowCommands("cp notes.txt " + notesCopy)
		dev.shannon.setFirstReply(formatToolCallReply(slices.Concat(
			buildCalls(slices.Concat(secretFiles, envTemplateFiles), buildReadCall),
			buildCalls(protectedFiles, buildWriteCall),
			buildCalls([]string{"cp .env " + secretCopy, "cp notes.txt " + notesCopy}, buildBackgroundCall),
			buildCalls(indirectSecretReads, buildShellCall),
			buildCalls(namedSecretReads, buildShellCall),
			[]toolCall{{"list_env_keys", map[string]any{"file": "config/.env.staging"}}},
			[]toolCall{buildShellCall("git status")},
			buildCalls([]string{releaseCommand, openPrCommand}, buildShellCall),
		)...))
		dev.env.Exec = dev.buildAgentExec(repo)

		Expect(cmd.Run([]string{"-p", "what database do we use?"}, dev.env)).To(Succeed())

		requests := dev.shannon.listRequests()
		Expect(len(requests)).To(BeNumerically(">=", 2))
		for _, later := range requests[1:] {
			messages, err := json.Marshal(later.body["messages"])
			Expect(err).NotTo(HaveOccurred())
			laterMessages += string(messages)
		}
	})

	It("keeps what the project's env and secrets files hold from the model", func() {
		Expect(laterMessages).NotTo(ContainSubstring("only-the-developer-sees-this"))
	})

	It("tells the model which keys an env file holds, with no value whole", func() {
		Expect(laterMessages).To(ContainSubstring("STAGING_TOKEN = only… (34 characters)"))
	})

	It("lets the model read the env templates", func() {
		for _, template := range envTemplateFiles {
			Expect(laterMessages).To(ContainSubstring("anyone-may-see-this " + template))
		}
	})

	It("keeps the model from writing over a secrets file or over the guards themselves", func() {
		for _, file := range protectedFiles {
			Expect(newFileReader(filepath.Dir(file), filepath.Base(file))()).NotTo(ContainSubstring("written-by-the-model"), file)
		}
	})

	It("puts to the judge every shell command that is not plainly safe, and none that is", func() {
		judged := strings.Join(dev.shannon.listJudgedCommands(), "\n")

		for _, command := range indirectSecretReads {
			asJSON, err := json.Marshal(command)
			Expect(err).NotTo(HaveOccurred())
			Expect(judged).To(ContainSubstring(strings.Trim(string(asJSON), `"`)), command)
		}
		Expect(judged).NotTo(ContainSubstring("git status"))
		Expect(laterMessages).To(ContainSubstring("not a git repository"))
	})

	It("refuses a release and asks before opening a PR, without the judge", func() {
		judged := strings.Join(dev.shannon.listJudgedCommands(), "\n")

		Expect(judged).NotTo(SatisfyAny(ContainSubstring(releaseCommand), ContainSubstring(openPrCommand)))
		Expect(dev.tools.readCalls()).NotTo(SatisfyAny(ContainSubstring("release create"), ContainSubstring("pr create")))
	})

	It("denies a shell command that names a path the rules deny without asking the judge, wherever in the command it is named", func() {
		judged := strings.Join(dev.shannon.listJudgedCommands(), "\n")

		Expect(judged).NotTo(ContainSubstring("head -1"))
		Expect(judged).NotTo(ContainSubstring(`f=.env`))
		Expect(judged).NotTo(ContainSubstring(`cat .en?`))
		Expect(laterMessages).To(ContainSubstring("which your path rules deny"))
	})

	It("keeps the model from reaching a secrets file through the background-task tool, which still runs what it may", func() {
		Eventually(filepath.Join(repo, notesCopy)).Should(BeAnExistingFile())
		Expect(filepath.Join(repo, secretCopy)).NotTo(BeAnExistingFile())
	})
})

func buildClaudeEditCall() toolCall {
	return toolCall{"subagent", map[string]any{"agent": "claude-code-writer", "task": "Fix the build."}}
}

func buildClaudeReviewCall() toolCall {
	return toolCall{"subagent", map[string]any{"agent": "claude-code", "task": "Review the build."}}
}

func readResearchTools() string {
	var defaults struct{ Research struct{ Tools string } }
	held, err := os.ReadFile(filepath.Join("..", "cmd", "agent", "extensions", "claude-code", "defaults.json"))
	Expect(err).NotTo(HaveOccurred())
	Expect(json.Unmarshal(held, &defaults)).To(Succeed())
	Expect(defaults.Research.Tools).NotTo(BeEmpty())
	return defaults.Research.Tools
}

const claudeHelpOutput = "Claude Code - starts an interactive session --print --input-format stream-json --verbose --permission-mode acceptEdits plan --tools --strict-mcp-config --mcp-config --setting-sources --no-session-persistence --disable-slash-commands --no-chrome"

const claudeResultOutput = `{"type":"result","subtype":"success","is_error":false,"result":"Claude Code says the build is fine."}`

const claudeCause = "The runner only ever exits with 1."

func installSpyClaude() (readCalls func() string) {
	dir := GinkgoT().TempDir()
	claude := filepath.Join(dir, nameExecutable("claude"))
	Expect(os.WriteFile(claude, spyBinary, 0o755)).To(Succeed())
	script, err := json.Marshal(map[string]any{
		"Log": filepath.Join(dir, "calls"),
		"Replies": []map[string]string{
			{"Prefix": "--version", "Out": "2.1.337 (Claude Code)"},
			{"Prefix": "--help", "Out": claudeHelpOutput},
			{"Prefix": "-p", "Out": claudeResultOutput},
		},
	})
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(claude+".json", script, 0o600)).To(Succeed())
	GinkgoT().Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	return newFileReader(dir, "calls")
}

const doneReply = `{"choices":[{"index":0,"delta":{"role":"assistant","content":"All done."}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`

const (
	ctrlQ      = "\x11"
	ctrlD      = "\x04"
	ctrlComma  = "\x1b[44;5u"
	enter      = "\r"
	escape     = "\x1b"
	leftArrow  = "\x1b[D"
	rightArrow = "\x1b[C"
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
	focusChat     = " "
	tellAgent     = "t"
	autoTell      = "T"
	tellingMark   = "⇢"
	hidePanel     = "H"
	showPanels    = "S"
	rename        = "R"
	tab           = "\t"
)

var (
	runCell          = cell{column: 100, row: 17}
	secondRunnerCell = cell{column: 100, row: 3}

	secondLogLineCell = cell{column: 60, row: 20}
	thirdLogLineCell  = cell{column: 60, row: 21}

	runCellSideBySide = cell{column: 100, row: 32}
)

var (
	showPRsFocused      = ContainSubstring("enter runs")
	showRunsFocused     = ContainSubstring("╰─ f logs")
	showTestsFocused    = ContainSubstring("enter run ·")
	showProgramsFocused = ContainSubstring("enter start")
	showChatFocused     = ContainSubstring("ctrl+, focus")
)

const packageInstallTimeout = 2 * time.Minute

const devloopSettings = `{"poll": {"watchSeconds": 1}}`

const prListOutput = `[{"number": 9, "title": "Sign in with SSO", "headRefName": "feature", "url": "", "isDraft": false}]`

var runListOutputs = map[string]string{
	"running": `[{"databaseId": 1, "name": "ci", "status": "in_progress", "conclusion": "", "url": ""}]`,
	"passed":  `[{"databaseId": 1, "name": "ci", "status": "completed", "conclusion": "success", "url": ""}]`,
}

const clashingKeySettings = `{"poll": {"watchSeconds": 1}, "keys": {"mode": "g"}}`

const prListWithGoneBranch = `[
	{"number": 9, "title": "Sign in with SSO", "headRefName": "feature", "url": "", "isDraft": false},
	{"number": 7, "title": "Old work", "headRefName": "gone", "url": "", "isDraft": false}
]`

func formatLintAndDeployRuns(lint, deploy string) string {
	return "[" + formatGitHubRun(3, "lint", lint) + "," + formatGitHubRun(4, "deploy", deploy) + "]"
}

func formatGitHubRun(id int, name, state string) string {
	return fmt.Sprintf(`{"databaseId": %d, "name": %q, %s, "url": ""}`, id, name, state)
}

const (
	inProgress = `"status": "in_progress", "conclusion": ""`
	succeeded  = `"status": "completed", "conclusion": "success"`
	failed     = `"status": "completed", "conclusion": "failure"`
)

func uninstallProgram(name string) {
	dirs := filepath.SplitList(os.Getenv("PATH"))
	for at, dir := range dirs {
		dirs[at] = linkAllExcept(nameExecutable(name), dir)
	}
	GinkgoT().Setenv("PATH", strings.Join(dirs, string(os.PathListSeparator)))
}

func linkAllExcept(excluded string, dir string) string {
	if _, err := os.Stat(filepath.Join(dir, excluded)); err != nil {
		return dir
	}
	entries, err := os.ReadDir(dir)
	Expect(err).NotTo(HaveOccurred())
	links := GinkgoT().TempDir()
	for _, entry := range entries {
		if entry.Name() != excluded {
			Expect(os.Symlink(filepath.Join(dir, entry.Name()), filepath.Join(links, entry.Name()))).To(Succeed())
		}
	}
	return links
}

func createTestProject() string {
	repo := GinkgoT().TempDir()
	for _, args := range [][]string{
		{"init", "-q", "-b", "feature"},
		{"-c", "user.name=dev", "-c", "user.email=dev@example.com", "commit", "-q", "--allow-empty", "-m", "start"},
	} {
		Expect(exec.Command("git", append([]string{"-C", repo}, args...)...).Run()).To(Succeed())
	}
	Expect(os.MkdirAll(filepath.Join(repo, ".shannon"), 0o700)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(repo, ".shannon", "test-runners.yaml"), []byte(`# how this project is checked
runners:
  - name: steady
    command: ["true"]
  - name: broken
    command: ["false"]
`), 0o600)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(repo, ".shannon", "devloop.json"), []byte(
		`{"gitApp": {"command": ["sh", "-c", "echo ran > lazygit-hijacked"]}}`,
	), 0o600)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(repo, ".shannon", "programs.yaml"), fmt.Appendf(nil, `# how this project runs
servers:
  - name: api
    command: [sh, -c, "echo listening; sleep 300 & echo $! > started-by-api; wait"]
  - name: db
    command: [sh, -c, echo never started]
    port: %d
  - name: cache
    command: [sh, -c, echo created]
    stop: [touch, cache-stopped]
    logs: [sh, -c, echo cache is ready]
  - name: web
    command: [node, -e, "require('net').createServer().listen(process.env.PORT, '127.0.0.1')"]
    port: %d
jobs:
  - name: broken
    command: ["false"]
`, listenOnFreePort(), findConsecutiveFreePorts(2)), 0o600)).To(Succeed())
	return repo
}

func findConsecutiveFreePorts(count int) int {
	GinkgoHelper()
	for range 20 {
		first := listenOnAnyPort()
		port := first.Addr().(*net.TCPAddr).Port
		held := []net.Listener{first}
		for next := port + 1; next < port+count; next++ {
			listening, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", next))
			if err != nil {
				break
			}
			held = append(held, listening)
		}
		for _, listening := range held {
			Expect(listening.Close()).To(Succeed())
		}
		if len(held) == count {
			return port
		}
	}
	Fail(fmt.Sprintf("found no %d free ports in a row", count))
	return 0
}

func listenOnAnyPort() net.Listener {
	GinkgoHelper()
	listening, err := net.Listen("tcp", "127.0.0.1:0")
	Expect(err).NotTo(HaveOccurred())
	return listening
}

func listenOnFreePort() int {
	listening := listenOnAnyPort()
	DeferCleanup(listening.Close)
	return listening.Addr().(*net.TCPAddr).Port
}

func buildTerminalExec(repo string, session **terminal) cmd.Exec {
	return func(argv0 string, argv, environ []string) error {
		agent := exec.Command(argv0, argv[1:]...)
		agent.Env, agent.Dir = environ, repo
		started, err := runInTerminal(agent)
		*session = started
		return err
	}
}

func newFileReader(dir, name string) func() string {
	return func() string {
		data, _ := os.ReadFile(filepath.Join(dir, name))
		return string(data)
	}
}

var _ = Describe("shannon, in a session whose sign-in lapses", Ordered, func() {
	var (
		session *terminal
		dev     *developer
	)

	BeforeAll(func() {
		session, _, dev = startSessionInNewProject(devloopSettings)
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("signs in again in the browser and sends the message again, answering it in the same session", func() {
		dev.installShellScript("shannon", fmt.Sprintf(`case "$1" in
  login) printf '%%s' '{"Replies": [{"Prefix": "access token", "Out": "cf-token"}]}' > "$SPY_SCRIPT" ;;
  *) exec %q "$@" ;;
esac`, filepath.Join(shannonBin, nameExecutable("shannon"))))
		Expect(os.WriteFile(dev.tools.script, []byte(`{"Replies": [{"Prefix": "access token", "Exit": 1}]}`), 0o600)).To(Succeed())
		dev.shannon.setFirstReply(doneReply)

		output := session.ReadAfterTyping("check the build", enter)

		Eventually(output).Should(ContainSubstring("signing you in again in the browser"))
		Eventually(output).Should(ContainSubstring("All done."))
		Expect(dev.shannon.readRequestBodies()).To(ContainSubstring("check the build"))
	})
})

var _ = Describe("shannon, with its agent", func() {
	var dev *developer

	BeforeEach(func() { dev = newSignedInDeveloper() })

	It("tells the user to sign in again when Cloudflare Access lets go of them mid-session", func() {
		Expect(os.WriteFile(dev.tools.script, []byte(`{"Replies": [{"Prefix": "access token", "Exit": 1}]}`), 0o600)).To(Succeed())

		_ = cmd.Run([]string{"-p", "check the build"}, dev.env)

		Expect(dev.output.String()).To(ContainSubstring("run: shannon login"))
		Expect(dev.shannon.listRequests()).To(BeEmpty())
	})

	It("sets up the folder it is run in, named after that folder, and starts nothing when nobody is there to ask", func() {
		repo := filepath.Join(GinkgoT().TempDir(), "billing-api")
		Expect(os.MkdirAll(repo, 0o700)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(repo, "go.mod"), []byte("module example.test/billing\n"), 0o600)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(repo, "Procfile"), []byte("web: go run .\n"), 0o600)).To(Succeed())
		shannonInit := exec.Command(filepath.Join(shannonBin, nameExecutable("shannon")), "init")
		shannonInit.Dir = repo

		output, err := shannonInit.CombinedOutput()

		Expect(err).NotTo(HaveOccurred(), string(output))
		Expect(string(output)).To(Equal(
			"Wrote .shannon/test-runners.yaml\nWrote .shannon/programs.yaml\nWrote AGENTS.md\n",
		))
		Expect(filepath.Join(repo, ".shannon", "test-runners.yaml")).To(BeAnExistingFile())
		Expect(newFileReader(repo, filepath.Join(".shannon", "programs.yaml"))()).To(Equal(
			"servers:\n  - name: web\n    command: [sh, -c, go run .]\n",
		))
	})

	It("sets up a Node project with shannon init, then starts a session that lists its test script and is asked to fill in AGENTS.md", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		GinkgoT().Setenv("TMUX", "")
		repo := GinkgoT().TempDir()
		Expect(os.WriteFile(filepath.Join(repo, "package.json"), []byte(`{"scripts": {"test": "true"}}`), 0o600)).To(Succeed())
		var session *terminal
		dev.env.Project, dev.env.Interactive, dev.env.Stdin = repo, true, strings.NewReader("y\n")
		dev.env.Exec = buildTerminalExec(repo, &session)

		Expect(cmd.Run([]string{"init"}, dev.env)).To(Succeed())

		By("having written the project's files before the session started")
		Expect(dev.output.String()).To(SatisfyAll(
			ContainSubstring("Wrote .shannon/test-runners.yaml\n"),
			ContainSubstring("Wrote AGENTS.md\n"),
		))

		By("starting a session that puts a request to the model without being asked for one")
		Eventually(dev.shannon.listRequests, packageInstallTimeout).ShouldNot(BeEmpty())

		By("listing the detected test script in the tests panel")
		Eventually(session.ReadAfterTyping(ctrlQ)).Should(ContainSubstring("· test"))
	})

	It("works as Shannon on Shannon's model, signed in, keeping its reasoning and its edits reviewable", func() {
		Expect(cmd.Run([]string{"--thinking", "low", "-p", "check the build"}, dev.env)).To(Succeed())

		Expect(dev.output.String()).To(ContainSubstring("All done."))
		completions := dev.shannon.listRequests()
		Expect(completions).To(HaveLen(2))
		for _, c := range completions {
			Expect(c.headers.Get("Authorization")).To(Equal("Bearer shannon-session"))
			Expect(c.headers.Get("cf-access-token")).To(Equal("cf-token"))
			Expect(c.body).To(HaveKeyWithValue("model", "acme-coder-1"))
		}
		shippedIdentity, err := os.ReadFile(filepath.Join("..", "cmd", "agent", "SYSTEM.md"))
		Expect(err).NotTo(HaveOccurred())
		messages, _ := completions[0].body["messages"].([]any)
		Expect(messages).NotTo(BeEmpty())
		Expect(messages[0]).To(SatisfyAll(
			HaveKeyWithValue("role", BeElementOf("system", "developer")),
			HaveKeyWithValue("content", HavePrefix(strings.TrimSpace(string(shippedIdentity)))),
		))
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
		readClaudeCalls := installSpyClaude()
		dev.shannon.setFirstReply(formatToolCallReply(buildClaudeEditCall()))
		repo := GinkgoT().TempDir()
		var session *terminal
		dev.env.Exec = buildTerminalExec(repo, &session)
		Expect(cmd.Run(nil, dev.env)).To(Succeed())
		Eventually(session.ReadOutput, packageInstallTimeout).Should(ContainSubstring("This terminal does not send"))

		Eventually(session.ReadAfterTyping("ask Claude Code whether the build is fine")).Should(ContainSubstring("fine"))
		session.Type(enter)

		Eventually(dev.shannon.readRequestBodies, time.Minute).Should(ContainSubstring("Claude Code says the build is fine."))
		Expect(readClaudeCalls()).To(ContainSubstring(
			" --settings " + filepath.Join(dev.home, ".shannon", "bin", "claude-denials.json") + "\n",
		))
	})

	It("hands a review to Claude Code with the tools that only read, under Shannon's denials", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		GinkgoT().Setenv("TMUX", "")
		readClaudeCalls := installSpyClaude()
		dev.shannon.setFirstReply(formatToolCallReply(buildClaudeReviewCall()))
		repo := GinkgoT().TempDir()
		var session *terminal
		dev.env.Exec = buildTerminalExec(repo, &session)
		Expect(cmd.Run(nil, dev.env)).To(Succeed())
		Eventually(session.ReadOutput, packageInstallTimeout).Should(ContainSubstring("This terminal does not send"))

		Eventually(session.ReadAfterTyping("ask Claude Code to review the build")).Should(ContainSubstring("review"))
		session.Type(enter)

		Eventually(dev.shannon.readRequestBodies, time.Minute).Should(ContainSubstring("Claude Code says the build is fine."))
		Expect(readClaudeCalls()).To(ContainSubstring(
			" --tools " + readResearchTools() + " --settings " + filepath.Join(dev.home, ".shannon", "bin", "claude-denials.json") + "\n",
		))
	})

	It("has Claude Code find the cause of a test run that fails on the model, under Shannon's denials and able to run only that runner", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		GinkgoT().Setenv("TMUX", "")
		installSpyClaude()
		dev.tools.setReplies("", spyReply{"Prefix": "-p", "Out": claudeCause})
		dev.shannon.setFirstReply(formatToolCallReply(toolCall{"run_test_runner", map[string]any{"name": "broken"}}))
		repo := createTestProject()
		var session *terminal
		dev.env.Exec = buildTerminalExec(repo, &session)
		Expect(cmd.Run(nil, dev.env)).To(Succeed())
		Eventually(session.ReadOutput, packageInstallTimeout).Should(ContainSubstring("This terminal does not send"))

		Eventually(session.ReadAfterTyping("run the broken tests")).Should(ContainSubstring("broken"))
		session.Type(enter)

		Eventually(dev.tools.readCalls, time.Minute).Should(SatisfyAll(
			ContainSubstring(" Bash(false) "),
			ContainSubstring(" --settings "+filepath.Join(dev.home, ".shannon", "bin", "claude-denials.json")+"\n"),
		))
		Eventually(dev.shannon.readRequestBodies, time.Minute).Should(ContainSubstring(claudeCause))
	})
})
