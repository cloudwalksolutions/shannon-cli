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
	mu          sync.Mutex
	completions []completion

	theModelsFirstReply string
	toolsCalled         string

	theJudgeAllows []string
	commandsJudged []string
)

func aDeveloperSignedInToShannon() {
	aDeveloperSignedInToShannonOnTheMachineAt(GinkgoT().TempDir())
}

func aDeveloperSignedInToShannonOnTheMachineAt(theirHome string) {
	realHome, err := os.UserHomeDir()
	Expect(err).NotTo(HaveOccurred())
	agent = filepath.Join(realHome, ".pi", "agent")
	home = theirHome
	completions, commandsJudged, theJudgeAllows = nil, nil, nil
	theModelsFirstReply = anInPlaceEditAfterThinking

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

	shannon = httptest.NewServer(http.HandlerFunc(shannonsModel))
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
	Expect(cmd.Run([]string{"login"}, env)).To(Succeed())
	out.Reset()
}

func shannonsModel(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/api/v1/auths/signin":
		fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
	case "/openai/chat/completions":
		defer GinkgoRecover()
		var body map[string]any
		data, _ := io.ReadAll(r.Body)
		Expect(json.Unmarshal(data, &body)).To(Succeed())
		if _, offersTools := body["tools"]; !offersTools {
			stream(w, theJudgesVerdictOn(body))
			return
		}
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
}

func theJudgesVerdictOn(asked map[string]any) string {
	messages, _ := asked["messages"].([]any)
	typed, _ := json.Marshal(messages[len(messages)-1])
	var command struct{ Content any }
	Expect(json.Unmarshal(typed, &command)).To(Succeed())
	judged, _ := json.Marshal(command.Content)
	mu.Lock()
	commandsJudged = append(commandsJudged, string(judged))
	mu.Unlock()
	verdict := "DENY: the stand-in judge allows only what a scenario names"
	for _, allowed := range theJudgeAllows {
		if strings.Contains(string(judged), allowed) {
			verdict = "ALLOW"
		}
	}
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
