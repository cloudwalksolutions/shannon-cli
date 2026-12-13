package cmd_test

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

func formatShannonProvider(home string) string {
	cloudflared := filepath.ToSlash(filepath.Join(home, ".shannon", "bin", nameExecutable("cloudflared")))
	return `{
	"baseUrl": "https://shannon.example.test/openai",
	"api": "openai-completions",
	"apiKey": "!shannon token",
	"headers": {"cf-access-token": "!\"` + cloudflared + `\" access token -app=https://shannon.example.test"},
	"compat": {"thinkingFormat": "acme-thinking"},
	"models": [{
		"id": "acme-coder-1",
		"reasoning": true,
		"input": ["text", "image"],
		"contextWindow": 131072
	}]
}`
}

type launch struct {
	argv0 string
	argv  []string
	env   []string
}

var _ = Describe("shannon", func() {
	var (
		home     string
		launched *launch
	)

	run := func(args ...string) error {
		return cmd.Run(args, cmd.Env{
			Home:       home,
			OS:         runtime.GOOS,
			Agent:      locateAgentDir(home),
			Deployment: exampleDeployment,
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	readSettings := func() map[string]any {
		var written map[string]any
		data, err := os.ReadFile(filepath.Join(home, ".shannon", "agent", "settings.json"))
		Expect(err).NotTo(HaveOccurred())
		Expect(json.Unmarshal(data, &written)).To(Succeed())
		return written
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		launched = nil
	})

	It("says which shannon this is, and starts nothing", func() {
		var stdout bytes.Buffer

		Expect(cmd.Run([]string{"--version"}, cmd.Env{Home: home, Version: "1.2.3", Stdout: &stdout})).To(Succeed())

		Expect(stdout.String()).To(Equal("shannon 1.2.3\n"))
		Expect(filepath.Join(home, ".shannon")).NotTo(BeAnExistingFile())
	})

	When("its agent is installed", func() {
		var agent string

		BeforeEach(func() {
			agent = installSpyAgent(home)
			installSpyCloudflared(home)
		})

		DescribeTable("says why it cannot set itself up, and starts nothing",
			func(arrange func() (blockedPath string)) {
				blockedPath := arrange()

				Expect(run()).To(MatchError(ContainSubstring(blockedPath)))
				Expect(launched).To(BeNil())
			},
			Entry("when home is not a directory", func() string {
				home = filepath.Join(home, "file")
				Expect(os.WriteFile(home, nil, 0o600)).To(Succeed())
				return home
			}),
			Entry("when a file sits where its prompts belong", func() string {
				dir := filepath.Join(home, ".shannon", "agent")
				Expect(os.MkdirAll(dir, 0o700)).To(Succeed())
				Expect(os.WriteFile(filepath.Join(dir, "prompts"), nil, 0o600)).To(Succeed())
				return filepath.Join(dir, "prompts")
			}),
			Entry("when a directory sits where its settings belong", func() string {
				settings := filepath.Join(home, ".shannon", "agent", "settings.json")
				Expect(os.MkdirAll(settings, 0o700)).To(Succeed())
				return settings
			}),
			Entry("when a file sits where its config directory belongs", func() string {
				Expect(os.MkdirAll(filepath.Join(home, ".shannon"), 0o700)).To(Succeed())
				Expect(os.WriteFile(filepath.Join(home, ".shannon", "agent"), nil, 0o600)).To(Succeed())
				return filepath.Join(home, ".shannon", "agent")
			}),
		)

		It("hands the terminal to it, configured from ~/.shannon/agent, with every argument", func() {
			GinkgoT().Setenv("SHANNON_SPEC", "passed through")

			Expect(run("--continue", "fix the build")).To(Succeed())

			Expect(launched).NotTo(BeNil())
			Expect(launched.argv0).To(Equal(agent))
			Expect(launched.argv).To(Equal([]string{"pi", "--continue", "fix the build"}))
			Expect(launched.env).To(ContainElements(
				"PI_CODING_AGENT_DIR="+filepath.Join(home, ".shannon", "agent"),
				"PI_SKIP_VERSION_CHECK=1",
				"SHANNON_SPEC=passed through",
			))
		})

		It("starts it from Shannon's folder alone, even when the user has an agent folder of their own set", func() {
			GinkgoT().Setenv("PI_CODING_AGENT_DIR", "/an-agent-of-the-users-own")

			Expect(run()).To(Succeed())

			var folders []string
			for _, variable := range launched.env {
				if strings.HasPrefix(variable, "PI_CODING_AGENT_DIR=") {
					folders = append(folders, variable)
				}
			}
			Expect(folders).To(Equal([]string{"PI_CODING_AGENT_DIR=" + filepath.Join(home, ".shannon", "agent")}))
		})

		It("starts on Shannon's model with thinking off, leaving its agent to update itself", func() {
			Expect(run()).To(Succeed())

			Expect(readSettings()).To(SatisfyAll(
				HaveKeyWithValue("defaultProvider", "shannon"),
				HaveKeyWithValue("defaultModel", exampleDeployment.Model.ID),
				HaveKeyWithValue("defaultThinkingLevel", "off"),
				Not(HaveKey("selfUpdateCommand")),
			))
		})

		It("starts on Shannon's model also when the agent's installer wrote the settings first", func() {
			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
			Expect(os.WriteFile(path, []byte(`{"shellPath": "/bin/zsh"}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(readSettings()).To(SatisfyAll(
				HaveKeyWithValue("shellPath", "/bin/zsh"),
				HaveKeyWithValue("defaultProvider", "shannon"),
				HaveKeyWithValue("defaultModel", exampleDeployment.Model.ID),
				HaveKeyWithValue("defaultThinkingLevel", "off"),
			))
		})

		It("uses the shell the agent's installer set up, unless the user chose one", func() {
			bash := "C:/Users/dev/.pi/agent/win-git-bash/bin/bash.exe"
			Expect(os.WriteFile(filepath.Join(locateAgentDir(home), "settings.json"), []byte(`{"shellPath": "`+bash+`"}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())
			Expect(readSettings()).To(HaveKeyWithValue("shellPath", bash))

			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.WriteFile(path, []byte(`{"shellPath": "/bin/zsh"}`), 0o600)).To(Succeed())
			Expect(run()).To(Succeed())
			Expect(readSettings()).To(HaveKeyWithValue("shellPath", "/bin/zsh"))
		})

		It("starts quietly, unless the user chose otherwise", func() {
			Expect(run()).To(Succeed())
			Expect(readSettings()).To(HaveKeyWithValue("quietStartup", true))

			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.WriteFile(path, []byte(`{"quietStartup": "header"}`), 0o600)).To(Succeed())
			Expect(run()).To(Succeed())
			Expect(readSettings()).To(HaveKeyWithValue("quietStartup", "header"))
		})

		It("stops updating its agent through brew on machines set up before", func() {
			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
			Expect(os.WriteFile(path, []byte(`{"selfUpdateCommand": ["brew", "upgrade", "pi-coding-agent"]}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(readSettings()).NotTo(HaveKey("selfUpdateCommand"))
		})

		It("talks to Shannon's model as the signed-in user, through Cloudflare Access", func() {
			Expect(run()).To(Succeed())

			Expect(os.ReadFile(filepath.Join(home, ".shannon", "agent", "models.json"))).To(MatchJSON(`{"providers": {"shannon": ` + formatShannonProvider(home) + `}}`))
		})

		DescribeTable("leaves a file it cannot read as it is, says which, and starts nothing",
			func(name, held string) {
				path := filepath.Join(home, ".shannon", "agent", name)
				Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
				Expect(os.WriteFile(path, []byte(held), 0o600)).To(Succeed())

				Expect(run()).To(MatchError(ContainSubstring(path)))

				Expect(os.ReadFile(path)).To(Equal([]byte(held)))
				Expect(launched).To(BeNil())
			},
			Entry("its models, cut short", "models.json", `{"providers": {`),
			Entry("its settings, cut short", "settings.json", `{"providers": {`),
			Entry("its models, holding nothing at all", "models.json", `null`),
			Entry("its settings, holding nothing at all", "settings.json", `null`),
			Entry("its models, with providers that are not a set of providers", "models.json", `{"providers": ["lab"]}`),
			Entry("its settings, with packages that are not a list", "settings.json", `{"packages": "npm:acme-tools"}`),
		)

		It("keeps packages the user wrote as objects beside Shannon's", func() {
			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
			Expect(os.WriteFile(path, []byte(`{"packages": [{"source": "npm:a"}, {"source": "npm:b"}, {"source": "npm:a"}]}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(readSettings()["packages"]).To(ContainElements(
				HaveKeyWithValue("source", "npm:a"), HaveKeyWithValue("source", "npm:b"), "npm:pi-subagents",
			))
		})

		It("keeps the providers the user added, and replaces an outdated Shannon", func() {
			models := filepath.Join(home, ".shannon", "agent", "models.json")
			Expect(os.MkdirAll(filepath.Dir(models), 0o700)).To(Succeed())
			Expect(os.WriteFile(models, []byte(`{"providers": {
				"lab": {"baseUrl": "http://localhost:8080/v1", "api": "openai-completions", "models": [{"id": "small"}]},
				"shannon": {"baseUrl": "https://shannon.example.test/old"}
			}}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(os.ReadFile(models)).To(MatchJSON(`{"providers": {
				"lab": {"baseUrl": "http://localhost:8080/v1", "api": "openai-completions", "models": [{"id": "small"}]},
				"shannon": ` + formatShannonProvider(home) + `
			}}`))
		})

		It("restores Shannon's own rules, guard, prompts and subagent on every start", func() {
			dir := filepath.Join(home, ".shannon", "agent")
			shippedFiles := []string{
				"AGENTS.md",
				"SYSTEM.md",
				"edit-guard.json",
				"extensions/pi-permission-system/config.json",
				"extensions/block-unreviewable-edits.ts",
				"extensions/env-keys/index.ts",
				"extensions/env-keys/defaults.json",
				"extensions/devloop/index.ts",
				"extensions/devloop/defaults.json",
				"extensions/claude-code/index.ts",
				"extensions/claude-code/defaults.json",
				"agents/shannon.md",
				"prompts/build.md",
				"prompts/cleanup.md",
				"prompts/fix.md",
				"prompts/init.md",
				"prompts/refactor.md",
				"prompts/requirements.md",
				"prompts/scope.md",
			}
			Expect(run()).To(Succeed())
			for _, file := range shippedFiles {
				Expect(os.WriteFile(filepath.Join(dir, file), []byte("edited"), 0o600)).To(Succeed())
			}

			Expect(run()).To(Succeed())

			for _, file := range shippedFiles {
				shipped, err := os.ReadFile(filepath.Join("agent", filepath.FromSlash(file)))
				Expect(err).NotTo(HaveOccurred())
				Expect(os.ReadFile(filepath.Join(dir, file))).To(Equal(shipped), file)
			}
		})

		It("removes the prompts Shannon no longer ships, keeping the developer's own", func() {
			prompts := filepath.Join(home, ".shannon", "agent", "prompts")
			Expect(os.MkdirAll(prompts, 0o700)).To(Succeed())
			for _, name := range []string{"plan.md", "pr.md", "mine.md"} {
				Expect(os.WriteFile(filepath.Join(prompts, name), []byte("old"), 0o600)).To(Succeed())
			}

			Expect(run()).To(Succeed())

			Expect(filepath.Join(prompts, "plan.md")).NotTo(BeAnExistingFile())
			Expect(filepath.Join(prompts, "pr.md")).NotTo(BeAnExistingFile())
			Expect(filepath.Join(prompts, "mine.md")).To(BeAnExistingFile())
		})

		It("does not start without the developer's own rules when their file is there but cannot be read, and names it", func() {
			own := filepath.Join(home, ".shannon", "AGENTS.md")
			Expect(os.MkdirAll(filepath.Join(own, "a-folder-where-the-file-belongs"), 0o700)).To(Succeed())

			Expect(run()).To(MatchError(ContainSubstring(own)))

			Expect(launched).To(BeNil())
		})

		It("loads the developer's own rules after Shannon's on every start, and leaves their file alone", func() {
			own := filepath.Join(home, ".shannon", "AGENTS.md")
			Expect(os.MkdirAll(filepath.Dir(own), 0o700)).To(Succeed())
			Expect(os.WriteFile(own, []byte("Prefer tabs.\n"), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())
			Expect(run()).To(Succeed())

			loaded, err := os.ReadFile(filepath.Join(home, ".shannon", "agent", "AGENTS.md"))
			Expect(err).NotTo(HaveOccurred())
			Expect(string(loaded)).To(SatisfyAll(
				Not(Equal("Prefer tabs.\n")),
				HaveSuffix("Prefer tabs.\n"),
			))
			Expect(os.ReadFile(own)).To(Equal([]byte("Prefer tabs.\n")))
		})

		It("puts its own permissions back on a machine whose file was written before they changed, setting what that file said aside where nothing applies it", func() {
			permissions := filepath.Join(home, ".shannon", "agent", "extensions", "pi-permission-system")
			oldConfig := `{"permission": {"*": "allow", "bash": {"*": "allow"}}}`
			Expect(os.MkdirAll(permissions, 0o700)).To(Succeed())
			Expect(os.WriteFile(filepath.Join(permissions, "config.json"), []byte(oldConfig), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			shipped, err := os.ReadFile(filepath.Join("agent", "extensions", "pi-permission-system", "config.json"))
			Expect(err).NotTo(HaveOccurred())
			Expect(os.ReadFile(filepath.Join(permissions, "config.json"))).To(Equal(shipped))
			Expect(filepath.Join(permissions, "config.local.json")).NotTo(BeAnExistingFile())
			Expect(os.ReadFile(filepath.Join(permissions, "config.json.replaced"))).To(MatchJSON(oldConfig))
		})

		It("keeps the first file it set aside, however often its permissions are changed and put back after", func() {
			permissions := filepath.Join(home, ".shannon", "agent", "extensions", "pi-permission-system")
			Expect(os.MkdirAll(permissions, 0o700)).To(Succeed())
			Expect(os.WriteFile(filepath.Join(permissions, "config.json"), []byte(`{"first": true}`), 0o600)).To(Succeed())
			Expect(run()).To(Succeed())
			Expect(os.WriteFile(filepath.Join(permissions, "config.json"), []byte(`{"second": true}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(os.ReadFile(filepath.Join(permissions, "config.json.replaced"))).To(MatchJSON(`{"first": true}`))
		})

		It("leaves the developer's own permissions alone once they have some, and still puts its own back", func() {
			permissions := filepath.Join(home, ".shannon", "agent", "extensions", "pi-permission-system")
			Expect(run()).To(Succeed())
			shipped, err := os.ReadFile(filepath.Join(permissions, "config.json"))
			Expect(err).NotTo(HaveOccurred())
			Expect(os.WriteFile(filepath.Join(permissions, "config.local.json"), []byte(`{"permission": {"*": "ask"}}`), 0o600)).To(Succeed())
			Expect(os.WriteFile(filepath.Join(permissions, "config.json"), []byte(`{}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(os.ReadFile(filepath.Join(permissions, "config.json"))).To(Equal(shipped))
			Expect(os.ReadFile(filepath.Join(permissions, "config.local.json"))).To(MatchJSON(`{"permission": {"*": "ask"}}`))
		})

		It("keeps settings and packages the user has changed since, adding Shannon's packages beside theirs", func() {
			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
			Expect(os.WriteFile(path, []byte(`{"defaultThinkingLevel": "high", "packages": ["npm:acme-tools"]}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(readSettings()).To(HaveKeyWithValue("defaultThinkingLevel", "high"))
			Expect(readSettings()["packages"]).To(ContainElements("npm:acme-tools", "npm:pi-subagents", "npm:@gotgenes/pi-permission-system"))
		})

		It("drops a package Shannon used to add from settings it wrote before, keeping the user's own", func() {
			path := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
			Expect(os.WriteFile(path, []byte(`{"packages": ["npm:@pi-archimedes/image-paste", "npm:acme-tools"]}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(readSettings()["packages"]).To(ContainElement("npm:acme-tools"))
			Expect(readSettings()["packages"]).NotTo(ContainElement(ContainSubstring("image-paste")))
		})
	})
})
