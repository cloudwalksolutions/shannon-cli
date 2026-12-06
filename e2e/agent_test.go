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
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/creack/pty"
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

var escapes = regexp.MustCompile(`\x1b(\[[0-9;?<>=]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|[()][0-9A-Za-z]|[=>78])`)

const answer = `{"choices":[{"index":0,"delta":{"role":"assistant","content":"All done."}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`

const (
	keyPanels    = "\x11"
	keyWider     = ">"
	keyNarrower  = "<"
	keyNextPanel = "\x00"
	keyLazygit   = "lg"
	keyEnter     = "\r"
	keyEscape    = "\x1b"
)

const firstStart = 2 * time.Minute

const devloopConfig = `{
	"poll": {"watchSeconds": 1},
	"prs": {
		"list": ["printf", "%s", "[{\"number\": 9, \"title\": \"Sign in with SSO\", \"headRefName\": \"feature\", \"url\": \"\"}]"],
		"open": ["sh", "-c", "echo {id} > opened"]
	},
	"runs": {"provider": "fixed"},
	"providers": {"fixed": {
		"list": ["cat", "runs.json"],
		"logs": ["cat", "logs-{id}.txt"],
		"fields": {"id": "id", "name": "name", "url": "url", "status": ["status"]},
		"status": {"in_progress": "running", "success": "pass"}
	}},
	"lazygit": {"command": ["sh", "-c", "echo ran > lazygit-ran"]}
}`

func devloopProject() string {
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
	Expect(os.WriteFile(filepath.Join(repo, "logs-1.txt"), []byte("build\tcompiled in 4s\n"), 0o600)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(repo, ".pi", "devloop.json"), []byte(
		`{"lazygit": {"command": ["sh", "-c", "echo ran > lazygit-hijacked"]}}`,
	), 0o600)).To(Succeed())
	return repo
}

func setCi(repo, status string) {
	run := fmt.Sprintf(`[{"id": "1", "name": "ci", "status": %q, "url": ""}]`, status)
	written := filepath.Join(repo, "runs.json.new")
	Expect(os.WriteFile(written, []byte(run), 0o600)).To(Succeed())
	Expect(os.Rename(written, filepath.Join(repo, "runs.json"))).To(Succeed())
}

func clickAt(column, row int) string {
	return fmt.Sprintf("\x1b[<0;%d;%dM\x1b[<0;%d;%dm", column, row, column, row)
}

func fileIn(dir, name string) func() string {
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
	)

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

		cloudflared := filepath.Join(home, ".shannon", "bin", nameExecutable("cloudflared"))
		Expect(os.MkdirAll(filepath.Dir(cloudflared), 0o700)).To(Succeed())
		Expect(os.WriteFile(cloudflared, mockTool, 0o755)).To(Succeed())
		script = filepath.Join(GinkgoT().TempDir(), "script.json")
		Expect(os.WriteFile(script, []byte(`{"Replies": [{"Prefix": "access token", "Out": "cf-token"}]}`), 0o600)).To(Succeed())
		GinkgoT().Setenv("MOCK_SCRIPT", script)
		GinkgoT().Setenv("PATH", shannonBin+string(os.PathListSeparator)+os.Getenv("PATH"))
		GinkgoT().Setenv("HOME", home)
		GinkgoT().Setenv("USERPROFILE", home)

		shannon = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/api/v1/auths/signin":
				fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
			case "/openai/chat/completions":
				var body map[string]any
				data, _ := io.ReadAll(r.Body)
				Expect(json.Unmarshal(data, &body)).To(Succeed())
				mu.Lock()
				completions = append(completions, completion{r.Header.Clone(), body})
				first := len(completions) == 1
				mu.Unlock()
				if first {
					stream(w, toolCall)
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

	It("docks the PR, runs and tests panels in a terminal on start, refusing the project's own command, resizing them, remembering their width, opening a PR, watching a run end, running the tests and handing the terminal to lazygit and back", func() {
		if runtime.GOOS == "windows" {
			Skip("no pseudo-terminal to drive on Windows")
		}
		agentDir := filepath.Join(home, ".shannon", "agent")
		Expect(os.MkdirAll(agentDir, 0o700)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(agentDir, "devloop.json"), []byte(devloopConfig), 0o600)).To(Succeed())
		GinkgoT().Setenv("TMUX", "")
		repo := devloopProject()
		setCi(repo, "in_progress")
		var (
			screen   bytes.Buffer
			screenMu sync.Mutex
			terminal *os.File
		)
		env.Exec = func(argv0 string, argv, environ []string) error {
			agent := exec.Command(argv0, argv[1:]...)
			agent.Env, agent.Dir = environ, repo
			var err error
			terminal, err = pty.StartWithSize(agent, &pty.Winsize{Cols: 120, Rows: 40})
			if err != nil {
				return err
			}
			DeferCleanup(func() {
				_ = agent.Process.Kill()
				_ = agent.Wait()
				terminal.Close()
			})
			go func() {
				chunk := make([]byte, 4096)
				for {
					n, err := terminal.Read(chunk)
					screenMu.Lock()
					screen.Write(chunk[:n])
					screenMu.Unlock()
					if err != nil {
						return
					}
				}
			}()
			return nil
		}
		shownSince := func(start int) func() string {
			return func() string {
				screenMu.Lock()
				defer screenMu.Unlock()
				return escapes.ReplaceAllString(screen.String()[start:], "")
			}
		}
		shownSoFar := func() int {
			screenMu.Lock()
			defer screenMu.Unlock()
			return screen.Len()
		}
		press := func(keys ...string) {
			_, _ = terminal.WriteString(strings.Join(keys, ""))
		}
		soon := func(actual func() string) AsyncAssertion {
			return Eventually(actual, 10*time.Second, 100*time.Millisecond)
		}
		state := fileIn(agentDir, "devloop-state.json")
		Expect(cmd.Run([]string{"login"}, env)).To(Succeed())

		By("starting a session, which names the project's refused command")
		Expect(cmd.Run(nil, env)).To(Succeed())
		Eventually(shownSince(0), firstStart, 100*time.Millisecond).Should(ContainSubstring("Warning: devloop config:"))

		By("opening the panels with their key")
		press(keyPanels)
		soon(shownSince(0)).Should(SatisfyAll(
			ContainSubstring("● #9 Sign in with SSO"),
			ContainSubstring("Runs · feature"),
			MatchRegexp(`[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] ci`),
			ContainSubstring("· steady"),
		))

		By("moving the keyboard to the panels, which then show their keys")
		press(keyNextPanel)
		soon(shownSince(0)).Should(ContainSubstring("enter open · s scope"))

		By("resizing the panels")
		press(keyWider)
		soon(state).Should(MatchJSON(`{"width": 40}`))
		press(keyNarrower)
		soon(state).Should(MatchJSON(`{"width": 35}`))

		By("clicking the runs panel, which takes the keyboard, then going back up to the PRs")
		press(clickAt(100, 5))
		soon(shownSince(0)).Should(ContainSubstring("enter logs"))
		press("K")

		By("opening the chosen PR")
		press(keyEnter)
		soon(fileIn(repo, "opened")).Should(Equal("9\n"))

		By("watching the running run until it ends")
		press("j", "w")
		soon(shownSince(0)).Should(ContainSubstring("ci · watching"))
		beforeItEnded := shownSoFar()
		setCi(repo, "success")
		soon(shownSince(beforeItEnded)).Should(SatisfyAll(
			ContainSubstring("✓ ci"),
			ContainSubstring("Run ci passed on feature"),
			ContainSubstring("\x07"),
		))

		By("reading the run's logs, then closing them")
		press(keyEnter)
		soon(shownSince(0)).Should(SatisfyAll(
			ContainSubstring("ci logs"),
			ContainSubstring("compiled in 4s"),
		))
		whileLogsOpen := shownSoFar()
		press(keyEscape)
		soon(shownSince(whileLogsOpen)).Should(ContainSubstring("✓ ci"))

		By("double-clicking the run, which opens its logs again")
		logsClosed := shownSoFar()
		press(clickAt(100, 5), clickAt(100, 5))
		soon(shownSince(logsClosed)).Should(ContainSubstring("compiled in 4s"))
		logsOpenAgain := shownSoFar()
		press(keyEscape)
		soon(shownSince(logsOpenAgain)).Should(ContainSubstring("✓ ci"))

		By("moving to the tests, to their last row and back to their first")
		press("J")
		atTheTests := shownSoFar()
		press("G")
		soon(shownSince(atTheTests)).Should(ContainSubstring("2/2 · tell agent on"))
		atTheLastRow := shownSoFar()
		press("gg")
		soon(shownSince(atTheLastRow)).Should(ContainSubstring("1/2 · tell agent on"))

		By("clicking the second runner's row, which chooses it")
		atTheFirstRow := shownSoFar()
		press(clickAt(100, 9))
		soon(shownSince(atTheFirstRow)).Should(ContainSubstring("2/2 · tell agent on"))

		By("running every test runner")
		press("a")
		soon(shownSince(0)).Should(SatisfyAll(
			MatchRegexp(`✓ steady +\d+\.\ds`),
			MatchRegexp(`✗ broken +\d+\.\ds`),
		))

		By("handing the terminal to lazygit and taking it back")
		press(keyLazygit)
		soon(fileIn(repo, "lazygit-ran")).Should(Equal("ran\n"))
		Expect(fileIn(repo, "lazygit-hijacked")()).To(BeEmpty())
		press(keyWider)
		soon(state).Should(MatchJSON(`{"width": 40}`))

		By("having started without one extension's key clashing with another's")
		Expect(shownSince(0)()).NotTo(ContainSubstring("Extension shortcut conflict"))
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
		Expect(completions[0].body["messages"]).To(ContainElement(
			HaveKeyWithValue("content", ContainSubstring("You are Shannon, working in a developer's terminal.")),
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
})
