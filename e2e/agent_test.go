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
	"sync"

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

const answer = `{"choices":[{"index":0,"delta":{"role":"assistant","content":"All done."}}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`

var _ = Describe("shannon, with its agent", func() {
	var (
		home        string
		agent       string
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
		bin := GinkgoT().TempDir()
		completions = nil

		for built, source := range map[string]string{
			filepath.Join(bin, nameExecutable("shannon")):                         "../cmd/shannon",
			filepath.Join(home, ".shannon", "bin", nameExecutable("cloudflared")): "../cmd/testdata/fake",
		} {
			build := exec.Command("go", "build", "-o", built, source)
			build.Stdout, build.Stderr = GinkgoWriter, GinkgoWriter
			Expect(build.Run()).To(Succeed())
		}
		script := filepath.Join(bin, "script.json")
		Expect(os.WriteFile(script, []byte(`{"Replies": [{"Prefix": "access token", "Out": "cf-token"}]}`), 0o600)).To(Succeed())
		GinkgoT().Setenv("FAKE_SCRIPT", script)
		GinkgoT().Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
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
	})

	It("works as Shannon on Shannon's model, signed in, keeping its reasoning and its edits reviewable", func() {
		var out bytes.Buffer
		env := cmd.Env{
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
				agent.Stdout, agent.Stderr = &out, GinkgoWriter
				return agent.Run()
			},
		}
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
