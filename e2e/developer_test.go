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
	"slices"
	"strings"
	"sync"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

type fakeShannon struct {
	mu              sync.Mutex
	requests        []completion
	judgedCommands  []string
	allowedCommands []string
	firstReply      string
}

func (s *fakeShannon) setFirstReply(chunks string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.firstReply = chunks
}

func (s *fakeShannon) allowCommands(commands ...string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.allowedCommands = commands
}

func (s *fakeShannon) listRequests() []completion {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.requests)
}

func (s *fakeShannon) listJudgedCommands() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.judgedCommands)
}

func (s *fakeShannon) recordRequest(request completion) (reply string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.requests = append(s.requests, request)
	if len(s.requests) == 1 {
		return s.firstReply
	}
	return doneReply
}

func (s *fakeShannon) recordJudgedCommand(command string) (verdict string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.judgedCommands = append(s.judgedCommands, command)
	for _, allowed := range s.allowedCommands {
		if strings.Contains(command, allowed) {
			return "ALLOW"
		}
	}
	return "DENY: the stand-in judge allows only what a scenario names"
}

func (s *fakeShannon) readRequestBodies() string {
	var bodies []map[string]any
	for _, request := range s.listRequests() {
		bodies = append(bodies, request.body)
	}
	text, err := json.Marshal(bodies)
	Expect(err).NotTo(HaveOccurred())
	return string(text)
}

func (s *fakeShannon) findMessage(containing string) string {
	for _, request := range s.listRequests() {
		messages, _ := request.body["messages"].([]any)
		for _, message := range messages {
			text, err := json.Marshal(message)
			Expect(err).NotTo(HaveOccurred())
			if strings.Contains(string(text), containing) {
				return string(text)
			}
		}
	}
	return ""
}

type developer struct {
	home    string
	env     cmd.Env
	output  *bytes.Buffer
	shannon *fakeShannon
	tools   spyTools
	binDir  string
}

func newSignedInDeveloper() *developer {
	return newSignedInDeveloperAt(GinkgoT().TempDir())
}

func newSignedInDeveloperAt(home string) *developer {
	realHome, err := os.UserHomeDir()
	Expect(err).NotTo(HaveOccurred())
	dev := &developer{
		home:    home,
		output:  &bytes.Buffer{},
		shannon: &fakeShannon{firstReply: sedEditReply},
		tools:   spyTools{filepath.Join(GinkgoT().TempDir(), "script.json"), filepath.Join(GinkgoT().TempDir(), "calls")},
		binDir:  GinkgoT().TempDir(),
	}

	cloudflared := filepath.Join(dev.home, ".shannon", "bin", nameExecutable("cloudflared"))
	Expect(os.MkdirAll(filepath.Dir(cloudflared), 0o700)).To(Succeed())
	Expect(os.WriteFile(cloudflared, spyBinary, 0o755)).To(Succeed())
	Expect(os.WriteFile(dev.tools.script, []byte(`{"Replies": [{"Prefix": "access token", "Out": "cf-token"}]}`), 0o600)).To(Succeed())
	GinkgoT().Setenv("SPY_SCRIPT", dev.tools.script)
	GinkgoT().Setenv("PATH", strings.Join([]string{dev.binDir, shannonBin, os.Getenv("PATH")}, string(os.PathListSeparator)))
	GinkgoT().Setenv("HOME", dev.home)
	GinkgoT().Setenv("USERPROFILE", dev.home)

	server := httptest.NewServer(http.HandlerFunc(dev.shannon.serve))
	DeferCleanup(server.Close)

	dev.env = cmd.Env{
		Home:  dev.home,
		OS:    runtime.GOOS,
		Agent: filepath.Join(realHome, ".pi", "agent"),
		Deployment: cmd.Deployment{
			URL:   server.URL,
			Model: cmd.Model{ID: "acme-coder-1", ContextWindow: 131072, ThinkingFormat: "qwen-chat-template"},
		},
		Stdout: dev.output,
		Stderr: GinkgoWriter,
		Exec:   dev.buildAgentExec(""),
	}
	Expect(cmd.Run([]string{"login"}, dev.env)).To(Succeed())
	dev.output.Reset()
	return dev
}

func (d *developer) locateAgentDir() string {
	return filepath.Join(d.home, ".shannon", "agent")
}

func (d *developer) buildAgentExec(repo string) cmd.Exec {
	return func(argv0 string, argv, environ []string) error {
		agent := exec.Command(argv0, argv[1:]...)
		agent.Env, agent.Dir = environ, repo
		agent.Stdout, agent.Stderr = d.output, d.output
		return agent.Run()
	}
}

func (d *developer) installGitHubAndLazygit() {
	d.installProgram("gh", spyBinary)
	d.installProgram("lazygit", spyBinary)
}

func (d *developer) installProgram(name string, program []byte) {
	Expect(os.WriteFile(filepath.Join(d.binDir, nameExecutable(name)), program, 0o755)).To(Succeed())
}

func (d *developer) installShellScript(name, script string) {
	d.installProgram(name, []byte("#!/bin/sh\n"+script+"\n"))
}

type spyTools struct{ script, calls string }

type spyReply = map[string]any

func (t spyTools) setReplies(runState string, first ...spyReply) {
	script, err := json.Marshal(map[string]any{
		"Log":     t.calls,
		"LogName": true,
		"Replies": append(first,
			spyReply{"Prefix": "access token", "Out": "cf-token"},
			spyReply{"Prefix": "pr list", "Out": prListOutput},
			spyReply{"Prefix": "repo view", "Out": "main"},
			spyReply{"Prefix": "run list", "Out": runListOutputs[runState]},
			spyReply{"Prefix": "run view 1 --log", "Out": "build\tinstalling\nbuild\tcompiled in 4s\nbuild\tdone in 6s"},
		),
	})
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(t.script+".new", script, 0o600)).To(Succeed())
	Expect(os.Rename(t.script+".new", t.script)).To(Succeed())
}

func (t spyTools) readCalls() string {
	calls, _ := os.ReadFile(t.calls)
	return "\n" + string(calls)
}

func (s *fakeShannon) serve(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/api/v1/auths/signin":
		fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
	case "/openai/chat/completions":
		defer GinkgoRecover()
		var body map[string]any
		data, _ := io.ReadAll(r.Body)
		Expect(json.Unmarshal(data, &body)).To(Succeed())
		if _, offersTools := body["tools"]; !offersTools {
			streamChunks(w, s.judgeCommand(body))
			return
		}
		streamChunks(w, s.recordRequest(completion{r.Header.Clone(), body}))
	default:
		http.NotFound(w, r)
	}
}

func (s *fakeShannon) judgeCommand(body map[string]any) string {
	messages, _ := body["messages"].([]any)
	lastMessage, _ := json.Marshal(messages[len(messages)-1])
	var message struct{ Content any }
	Expect(json.Unmarshal(lastMessage, &message)).To(Succeed())
	command, _ := json.Marshal(message.Content)
	verdict := s.recordJudgedCommand(string(command))
	chunk, _ := json.Marshal(map[string]any{"choices": []map[string]any{{"index": 0, "delta": map[string]string{"role": "assistant", "content": verdict}}}})
	return string(chunk) + `
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`
}

func streamChunks(w http.ResponseWriter, chunks string) {
	w.Header().Set("Content-Type", "text/event-stream")
	for _, chunk := range bytes.Split([]byte(chunks), []byte("\n")) {
		fmt.Fprintf(w, "data: %s\n\n", chunk)
	}
	fmt.Fprint(w, "data: [DONE]\n\n")
}
