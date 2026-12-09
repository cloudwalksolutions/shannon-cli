package cmd_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

type fakeOllama struct {
	mu            sync.Mutex
	models        map[string][]string
	created       map[string]map[string]any
	pulled        []string
	failCreateFor string
	readyFile     string
	isHanging     bool

	hangingPath string
	failsPull   bool
	specDone    chan struct{}
}

func (o *fakeOllama) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if o.isHanging || r.URL.Path == o.hangingPath {
		select {
		case <-o.specDone:
		case <-time.After(5 * time.Second):
		}
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if _, err := os.Stat(o.readyFile); o.readyFile != "" && err != nil {
		http.Error(w, "not installed yet", http.StatusServiceUnavailable)
		return
	}
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	switch r.URL.Path {
	case "/api/tags":
		names := []string{}
		for name := range o.models {
			names = append(names, name)
		}
		sort.Strings(names)
		models := []map[string]string{}
		for _, name := range names {
			models = append(models, map[string]string{"name": name})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"models": models})
	case "/api/show":
		capabilities, ok := o.models[body["model"].(string)]
		if !ok {
			http.NotFound(w, r)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"capabilities": capabilities})
	case "/api/create":
		name := body["model"].(string)
		if o.failCreateFor == name {
			http.Error(w, `{"error":"no space left on device"}`, http.StatusInternalServerError)
			return
		}
		o.created[name] = body
		o.models[name] = o.models[body["from"].(string)]
		fmt.Fprintln(w, `{"status":"success"}`)
	case "/api/pull":
		if o.failsPull {
			http.Error(w, `{"error":"no space left on device"}`, http.StatusInternalServerError)
			return
		}
		name := body["model"].(string)
		o.pulled = append(o.pulled, name)
		o.models[name] = []string{"completion", "tools", "thinking"}
		fmt.Fprintln(w, `{"status":"success"}`)
	default:
		http.NotFound(w, r)
	}
}

func formatLocalProvider(ollama string, models ...string) string {
	return `{"baseUrl": "` + ollama + `/v1", "api": "openai-completions", "apiKey": "local", "models": [` +
		strings.Join(models, ",") + `]}`
}

var _ = Describe("shannon, with local models", func() {
	var (
		home        string
		ollama      *fakeOllama
		server      *httptest.Server
		shannon     *httptest.Server
		installer   *httptest.Server
		shell       string
		stderr      *bytes.Buffer
		launched    *launch
		interactive bool
		memory      uint64
		answer      string
		timeouts    cmd.Timeouts
	)

	run := func(args ...string) error {
		return cmd.Run(args, cmd.Env{
			Timeouts:        timeouts,
			Home:            home,
			OS:              runtime.GOOS,
			Agent:           locateAgentDir(home),
			Deployment:      buildDeployment(shannon.URL),
			Ollama:          server.URL,
			OllamaInstaller: installer.URL + "/install",
			OllamaStartup:   time.Second,
			Shell:           []string{shell},
			Memory:          memory,
			Interactive:     interactive,
			Stdin:           strings.NewReader(answer),
			Stdout:          GinkgoWriter,
			Stderr:          stderr,
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	readProviders := func() map[string]string {
		var models struct{ Providers map[string]json.RawMessage }
		data, err := os.ReadFile(filepath.Join(home, ".shannon", "agent", "models.json"))
		Expect(err).NotTo(HaveOccurred())
		Expect(json.Unmarshal(data, &models)).To(Succeed())
		providers := map[string]string{}
		for name, provider := range models.Providers {
			providers[name] = string(provider)
		}
		return providers
	}

	BeforeEach(func() {
		home, timeouts = GinkgoT().TempDir(), cmd.Timeouts{}
		installSpyAgent(home)
		installSpyCloudflared(home)
		Expect(cmd.DeclineOffersExcept(home, "local")).To(Succeed())
		stderr = &bytes.Buffer{}
		launched = nil
		interactive, memory, answer = false, 0, ""
		specDone := make(chan struct{})
		ollama = &fakeOllama{models: map[string][]string{}, created: map[string]map[string]any{}, specDone: specDone}
		server = httptest.NewServer(ollama)
		DeferCleanup(server.Close)
		DeferCleanup(func() { close(specDone) })
		shannon = httptest.NewServer(http.RedirectHandler("https://access.example.test/login", http.StatusFound))
		DeferCleanup(shannon.Close)
		installer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, "install Ollama")
		}))
		DeferCleanup(installer.Close)
		shell = filepath.Join(GinkgoT().TempDir(), nameExecutable("shell"))
		Expect(os.WriteFile(shell, spyBinary, 0o755)).To(Succeed())
		GinkgoT().Setenv("PATH", GinkgoT().TempDir())
	})

	When("Ollama is not installed", func() {
		var readyFile string

		scriptInstaller := func(installPath string, exitCode int) {
			script, _ := json.Marshal(map[string]any{"Replies": []map[string]any{{"Prefix": "", "Install": installPath, "Exit": exitCode}}})
			path := filepath.Join(home, "script.json")
			Expect(os.WriteFile(path, script, 0o600)).To(Succeed())
			GinkgoT().Setenv("SPY_SCRIPT", path)
		}

		BeforeEach(func() {
			readyFile = filepath.Join(home, "ollama-installed")
			ollama.readyFile = readyFile
			interactive, memory, answer = true, 24<<30, "y\n"
		})

		It("offers to install it with the model that fits this machine, and sets both up", func() {
			scriptInstaller(readyFile, 0)

			Expect(run()).To(Succeed())

			Expect(stderr.String()).To(HavePrefix("Install Ollama and qwen3:14b (9GB) to keep working when Shannon is unreachable? [y/N] "))
			Expect(ollama.pulled).To(Equal([]string{"qwen3:14b"}))
			Expect(readProviders()["local"]).To(MatchJSON(formatLocalProvider(server.URL,
				`{"id": "shannon-qwen3:14b", "reasoning": true, "input": ["text"], "contextWindow": 65536}`,
			)))
			Expect(launched).NotTo(BeNil())
		})

		DescribeTable("says why, and starts on Shannon",
			func(arrange func(), reason string) {
				arrange()

				Expect(run()).To(Succeed())

				Expect(stderr.String()).To(ContainSubstring(reason))
				Expect(ollama.pulled).To(BeEmpty())
				Expect(readProviders()).NotTo(HaveKey("local"))
				Expect(launched).NotTo(BeNil())
			},
			Entry("when its installer fails", func() {
				scriptInstaller(readyFile, 1)
			}, "Ollama could not be installed: exit status 1"),
			Entry("when it does not start after installing", func() {
				scriptInstaller(filepath.Join(home, "elsewhere"), 0)
			}, "Ollama could not be installed: it did not start"),
		)

		It("leaves an Ollama that is installed but stopped alone", func() {
			installSpyTool("ollama")

			Expect(run()).To(Succeed())

			Expect(stderr.String()).To(BeEmpty())
			Expect(launched).NotTo(BeNil())
		})
	})

	DescribeTable("starts on the most capable local model when Shannon cannot be reached, and says so",
		func(arrange func()) {
			arrange()
			ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
			ollama.models["qwen3.6:35b"] = []string{"completion", "tools", "vision", "thinking"}

			Expect(run("fix the build")).To(Succeed())

			Expect(launched).NotTo(BeNil())
			Expect(launched.argv).To(Equal([]string{"pi", "--model", "local/shannon-qwen3.6:35b", "fix the build"}))
			Expect(stderr.String()).To(Equal("Shannon is unreachable; using local model shannon-qwen3.6:35b\n"))
		},
		Entry("when nothing answers", func() { shannon.Close() }),
		Entry("when Cloudflare answers that Shannon is down", func() {
			shannon.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(530)
			})
		}),
	)

	It("prefers a model it knows over one it does not, without Shannon", func() {
		shannon.Close()
		ollama.models["acme-coder:70b"] = []string{"completion", "tools"}
		ollama.models["qwen3:8b"] = []string{"completion", "tools", "thinking"}

		Expect(run()).To(Succeed())

		Expect(launched).NotTo(BeNil())
		Expect(launched.argv).To(Equal([]string{"pi", "--model", "local/shannon-qwen3:8b"}))
	})

	It("does not fall back to a local model it could not offer, the name being taken by a provider of the user's own", func() {
		shannon.Close()
		ollama.models["qwen3:8b"] = []string{"completion", "tools", "thinking"}
		models := filepath.Join(home, ".shannon", "agent", "models.json")
		Expect(os.MkdirAll(filepath.Dir(models), 0o700)).To(Succeed())
		Expect(os.WriteFile(models, []byte(`{"providers": {"local": {"baseUrl": "http://localhost:1234/v1"}}}`), 0o600)).To(Succeed())

		Expect(run()).To(Succeed())

		Expect(launched.argv).To(Equal([]string{"pi"}))
	})

	It("keeps the model the user asked for, even without Shannon", func() {
		shannon.Close()
		ollama.models["qwen3.6:35b"] = []string{"completion", "tools", "vision", "thinking"}

		Expect(run("--model", "local/shannon-qwen3:8b", "fix the build")).To(Succeed())

		Expect(launched).NotTo(BeNil())
		Expect(launched.argv).To(Equal([]string{"pi", "--model", "local/shannon-qwen3:8b", "fix the build"}))
	})

	When("Ollama has no model that can use tools", func() {
		BeforeEach(func() {
			ollama.models["llava:7b"] = []string{"completion", "vision"}
		})

		It("offers the model that fits this machine, and sets it up once downloaded", func() {
			interactive, memory, answer = true, 24<<30, "y\n"

			Expect(run()).To(Succeed())

			Expect(stderr.String()).To(Equal("Download qwen3:14b (9GB) to keep working when Shannon is unreachable? [y/N] " +
				"Downloading qwen3:14b; this can take a while.\n"))
			Expect(ollama.pulled).To(Equal([]string{"qwen3:14b"}))
			Expect(readProviders()["local"]).To(MatchJSON(formatLocalProvider(server.URL,
				`{"id": "shannon-qwen3:14b", "reasoning": true, "input": ["text"], "contextWindow": 65536}`,
			)))
			Expect(launched).NotTo(BeNil())
		})

		It("says the model could not be downloaded, and why, and starts on Shannon", func() {
			interactive, memory, answer = true, 24<<30, "y\n"
			ollama.failsPull = true

			Expect(run()).To(Succeed())

			Expect(stderr.String()).To(ContainSubstring("downloading qwen3:14b: 500"))
			Expect(readProviders()).NotTo(HaveKey("local"))
			Expect(launched).NotTo(BeNil())
		})

		DescribeTable("downloads nothing, and starts on Shannon",
			func(arrange func()) {
				interactive, memory, answer = true, 64<<30, "y\n"
				arrange()
				stderr.Reset()

				Expect(run()).To(Succeed())

				Expect(stderr.String()).To(BeEmpty())
				Expect(ollama.pulled).To(BeEmpty())
				Expect(readProviders()).NotTo(HaveKey("local"))
				Expect(launched).NotTo(BeNil())
			},
			Entry("when nobody is at the terminal to answer", func() { interactive = false }),
			Entry("when the machine has too little memory for any of them", func() { memory = 15 << 30 }),
			Entry("when the user said no before", func() {
				answer = "n\n"
				Expect(run()).To(Succeed())
				answer = "y\n"
			}),
		)
	})

	It("starts without local models when Ollama takes too long to say what it has", func() {
		ollama.isHanging = true
		timeouts.Quick = 50 * time.Millisecond
		started := time.Now()

		Expect(run()).To(Succeed())

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
		Expect(launched).NotTo(BeNil())
	})

	DescribeTable("starts without a local model that Ollama takes too long to",
		func(hangingPath string) {
			ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
			ollama.hangingPath = hangingPath
			timeouts = cmd.Timeouts{Quick: 50 * time.Millisecond, Download: 100 * time.Millisecond}
			started := time.Now()

			Expect(run()).To(Succeed())

			Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
			Expect(readProviders()).NotTo(HaveKey("local"))
			Expect(launched).NotTo(BeNil())
		},
		Entry("describe", "/api/show"),
		Entry("make its copy of", "/api/create"),
	)

	It("stays on Shannon while it can be reached", func() {
		ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}

		Expect(run("fix the build")).To(Succeed())

		Expect(launched).NotTo(BeNil())
		Expect(launched.argv).To(Equal([]string{"pi", "fix the build"}))
		Expect(stderr.String()).To(BeEmpty())
	})

	DescribeTable("leaves alone a provider the user named local themselves, pointing somewhere of their own",
		func(hasModel bool) {
			if hasModel {
				ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
			}
			userProvider := `{"baseUrl": "http://localhost:1234/v1", "api": "openai-completions", "models": [{"id": "lm-studio"}]}`
			models := filepath.Join(home, ".shannon", "agent", "models.json")
			Expect(os.MkdirAll(filepath.Dir(models), 0o700)).To(Succeed())
			Expect(os.WriteFile(models, []byte(`{"providers": {"local": `+userProvider+`}}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(readProviders()["local"]).To(MatchJSON(userProvider))
		},
		Entry("when Ollama has nothing to offer", false),
		Entry("when Ollama has a model Shannon would have offered", true),
	)

	It("stops offering local models once Ollama is gone", func() {
		ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
		Expect(run()).To(Succeed())
		server.Close()

		Expect(run()).To(Succeed())

		Expect(readProviders()).To(HaveKey("shannon"))
		Expect(readProviders()).NotTo(HaveKey("local"))
		Expect(launched).NotTo(BeNil())
	})

	It("does not offer a model whose copy Ollama would not make", func() {
		ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
		ollama.models["qwen3:8b"] = []string{"completion", "tools", "thinking"}
		ollama.failCreateFor = "shannon-qwen3:8b"

		Expect(run()).To(Succeed())

		Expect(readProviders()["local"]).To(MatchJSON(formatLocalProvider(server.URL,
			`{"id": "shannon-qwen3:14b", "reasoning": true, "input": ["text"], "contextWindow": 65536}`,
		)))
	})

	It("offers each local model that can use tools, with room for a coding session", func() {
		ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
		ollama.models["qwen3.6:35b"] = []string{"completion", "tools", "vision", "thinking"}
		ollama.models["llava:7b"] = []string{"completion", "vision"}

		Expect(run()).To(Succeed())

		Expect(launched).NotTo(BeNil())
		Expect(ollama.created).To(HaveLen(2))
		Expect(ollama.created["shannon-qwen3:14b"]).To(HaveKeyWithValue("from", "qwen3:14b"))
		Expect(ollama.created["shannon-qwen3:14b"]).To(HaveKeyWithValue("parameters", HaveKeyWithValue("num_ctx", BeNumerically("==", 65536))))
		Expect(readProviders()["local"]).To(MatchJSON(formatLocalProvider(server.URL,
			`{"id": "shannon-qwen3.6:35b", "reasoning": true, "input": ["text", "image"], "contextWindow": 65536}`,
			`{"id": "shannon-qwen3:14b", "reasoning": true, "input": ["text"], "contextWindow": 65536}`,
		)))
	})

	It("reuses the copies it made on an earlier start", func() {
		ollama.models["qwen3:14b"] = []string{"completion", "tools", "thinking"}
		Expect(run()).To(Succeed())
		ollama.created = map[string]map[string]any{}

		Expect(run()).To(Succeed())

		Expect(ollama.created).To(BeEmpty())
		Expect(readProviders()["local"]).To(MatchJSON(formatLocalProvider(server.URL,
			`{"id": "shannon-qwen3:14b", "reasoning": true, "input": ["text"], "contextWindow": 65536}`,
		)))
	})
})
