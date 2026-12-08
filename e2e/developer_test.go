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

var (
	home        string
	agent       string
	script      string
	out         bytes.Buffer
	env         cmd.Env
	shannon     *httptest.Server
	model       *fakeShannon
	toolsCalled string
)

type fakeShannon struct {
	mu          sync.Mutex
	requests    []completion
	judged      []string
	judgeAllows []string
	firstReply  string
}

func (s *fakeShannon) replyFirstWith(chunks string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.firstReply = chunks
}

func (s *fakeShannon) allowJudging(commands ...string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.judgeAllows = commands
}

func (s *fakeShannon) listRequests() []completion {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.requests)
}

func (s *fakeShannon) listCommandsJudged() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.judged)
}

func (s *fakeShannon) recordRequest(request completion) (reply string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.requests = append(s.requests, request)
	if len(s.requests) == 1 {
		return s.firstReply
	}
	return answer
}

func (s *fakeShannon) recordJudged(command string) (verdict string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.judged = append(s.judged, command)
	for _, allowed := range s.judgeAllows {
		if strings.Contains(command, allowed) {
			return "ALLOW"
		}
	}
	return "DENY: the stand-in judge allows only what a scenario names"
}

func (s *fakeShannon) readWhatItWasSent() string {
	var sent []map[string]any
	for _, request := range s.listRequests() {
		sent = append(sent, request.body)
	}
	text, err := json.Marshal(sent)
	Expect(err).NotTo(HaveOccurred())
	return string(text)
}

type developer struct {
	home     string
	env      cmd.Env
	said     *bytes.Buffer
	shannon  *fakeShannon
	tools    spiedTools
	programs string
}

func aDeveloperSignedInToShannon() *developer {
	return aDeveloperSignedInToShannonOnTheMachineAt(GinkgoT().TempDir())
}

func aDeveloperSignedInToShannonOnTheMachineAt(theirHome string) *developer {
	realHome, err := os.UserHomeDir()
	Expect(err).NotTo(HaveOccurred())
	dev := &developer{
		home:     theirHome,
		said:     &out,
		shannon:  &fakeShannon{firstReply: anInPlaceEditAfterThinking},
		tools:    spiedTools{filepath.Join(GinkgoT().TempDir(), "script.json"), filepath.Join(GinkgoT().TempDir(), "calls")},
		programs: GinkgoT().TempDir(),
	}

	cloudflared := filepath.Join(dev.home, ".shannon", "bin", nameExecutable("cloudflared"))
	Expect(os.MkdirAll(filepath.Dir(cloudflared), 0o700)).To(Succeed())
	Expect(os.WriteFile(cloudflared, scriptedSpy, 0o755)).To(Succeed())
	Expect(os.WriteFile(dev.tools.script, []byte(`{"Replies": [{"Prefix": "access token", "Out": "cf-token"}]}`), 0o600)).To(Succeed())
	GinkgoT().Setenv("SPY_SCRIPT", dev.tools.script)
	GinkgoT().Setenv("PATH", strings.Join([]string{dev.programs, shannonBin, os.Getenv("PATH")}, string(os.PathListSeparator)))
	GinkgoT().Setenv("HOME", dev.home)
	GinkgoT().Setenv("USERPROFILE", dev.home)

	server := httptest.NewServer(http.HandlerFunc(dev.shannon.serve))
	DeferCleanup(server.Close)

	dev.said.Reset()
	dev.env = cmd.Env{
		Home:  dev.home,
		OS:    runtime.GOOS,
		Agent: filepath.Join(realHome, ".pi", "agent"),
		Deployment: cmd.Deployment{
			URL:   server.URL,
			Model: cmd.Model{ID: "acme-coder-1", ContextWindow: 131072, ThinkingFormat: "qwen-chat-template"},
		},
		Stdout: dev.said,
		Stderr: GinkgoWriter,
		Exec:   dev.runningTheAgentIn(""),
	}
	Expect(cmd.Run([]string{"login"}, dev.env)).To(Succeed())
	dev.said.Reset()
	home, env, model, script, toolsCalled, installedPrograms = dev.home, dev.env, dev.shannon, dev.tools.script, dev.tools.calls, dev.programs
	return dev
}

func (d *developer) agentFolder() string {
	return filepath.Join(d.home, ".shannon", "agent")
}

func (d *developer) runningTheAgentIn(repo string) cmd.Exec {
	return func(argv0 string, argv, environ []string) error {
		agent := exec.Command(argv0, argv[1:]...)
		agent.Env, agent.Dir = environ, repo
		agent.Stdout, agent.Stderr = d.said, d.said
		return agent.Run()
	}
}

func (d *developer) installGitHubAndLazygit() {
	d.installProgram("gh", scriptedSpy)
	d.installProgram("lazygit", scriptedSpy)
}

func (d *developer) installProgram(name string, program []byte) {
	Expect(os.WriteFile(filepath.Join(d.programs, nameExecutable(name)), program, 0o755)).To(Succeed())
}

func (d *developer) installShellScript(name, script string) {
	d.installProgram(name, []byte("#!/bin/sh\n"+script+"\n"))
}

type spiedTools struct{ script, calls string }

type toolsReply = map[string]any

func (t spiedTools) answer(theRun string, first ...toolsReply) {
	answers, err := json.Marshal(map[string]any{
		"Log":     t.calls,
		"LogName": true,
		"Replies": append(first,
			toolsReply{"Prefix": "access token", "Out": "cf-token"},
			toolsReply{"Prefix": "pr list", "Out": thePRsGitHubLists},
			toolsReply{"Prefix": "run list", "Out": theRunAsGitHubListsIt[theRun]},
			toolsReply{"Prefix": "run view 1 --log", "Out": "build\tcompiled in 4s"},
		),
	})
	Expect(err).NotTo(HaveOccurred())
	Expect(os.WriteFile(t.script+".new", answers, 0o600)).To(Succeed())
	Expect(os.Rename(t.script+".new", t.script)).To(Succeed())
}

func (t spiedTools) listCalls() string {
	called, _ := os.ReadFile(t.calls)
	return "\n" + string(called)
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
			stream(w, s.judge(body))
			return
		}
		stream(w, s.recordRequest(completion{r.Header.Clone(), body}))
	default:
		http.NotFound(w, r)
	}
}

func (s *fakeShannon) judge(asked map[string]any) string {
	messages, _ := asked["messages"].([]any)
	typed, _ := json.Marshal(messages[len(messages)-1])
	var command struct{ Content any }
	Expect(json.Unmarshal(typed, &command)).To(Succeed())
	judged, _ := json.Marshal(command.Content)
	verdict := s.recordJudged(string(judged))
	said, _ := json.Marshal(map[string]any{"choices": []map[string]any{{"index": 0, "delta": map[string]string{"role": "assistant", "content": verdict}}}})
	return string(said) + `
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`
}

func stream(w http.ResponseWriter, chunks string) {
	w.Header().Set("Content-Type", "text/event-stream")
	for _, chunk := range bytes.Split([]byte(chunks), []byte("\n")) {
		fmt.Fprintf(w, "data: %s\n\n", chunk)
	}
	fmt.Fprint(w, "data: [DONE]\n\n")
}

func theToolsCalled() string {
	called, _ := os.ReadFile(toolsCalled)
	return "\n" + string(called)
}
