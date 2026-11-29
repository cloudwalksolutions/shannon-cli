package cmd_test

import (
	"os"
	"path/filepath"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

const shannonProvider = `{
	"baseUrl": "https://shannon.example.test/openai",
	"api": "openai-completions",
	"apiKey": "!shannon token",
	"headers": {"cf-access-token": "!cloudflared access token -app=https://shannon.example.test"},
	"compat": {"thinkingFormat": "qwen-chat-template"},
	"models": [{
		"id": "qwen3.6-35b-a3b",
		"reasoning": true,
		"input": ["text", "image"],
		"contextWindow": 262144
	}]
}`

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
			Home:    home,
			Shannon: "https://shannon.example.test",
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		launched = nil
	})

	When("its agent is not installed", func() {
		BeforeEach(func() {
			GinkgoT().Setenv("PATH", GinkgoT().TempDir())
		})

		It("says to reinstall shannon, and starts nothing", func() {
			err := run()

			Expect(err).To(MatchError(ContainSubstring("brew reinstall --cask cloudwalksolutions/tap/shannon-cli")))
			Expect(launched).To(BeNil())
			Expect(filepath.Join(home, ".shannon")).NotTo(BeAnExistingFile())
		})
	})

	When("its agent is installed", func() {
		var agent string

		BeforeEach(func() {
			bin := GinkgoT().TempDir()
			agent = filepath.Join(bin, "pi")
			Expect(os.WriteFile(agent, []byte("#!/bin/sh\n"), 0o755)).To(Succeed())
			GinkgoT().Setenv("PATH", bin)
		})

		DescribeTable("says why it cannot set itself up, and starts nothing",
			func(arrange func()) {
				arrange()

				Expect(run()).NotTo(Succeed())
				Expect(launched).To(BeNil())
			},
			Entry("when home is not a directory", func() {
				home = filepath.Join(home, "file")
				Expect(os.WriteFile(home, nil, 0o600)).To(Succeed())
			}),
			Entry("when home is read-only", func() {
				Expect(os.Chmod(home, 0o500)).To(Succeed())
				DeferCleanup(os.Chmod, home, os.FileMode(0o700))
			}),
			Entry("when its config directory is read-only", func() {
				dir := filepath.Join(home, ".shannon", "agent")
				Expect(os.MkdirAll(dir, 0o700)).To(Succeed())
				Expect(os.Chmod(dir, 0o500)).To(Succeed())
				DeferCleanup(os.Chmod, dir, os.FileMode(0o700))
			}),
		)

		It("hands the terminal to it, configured from ~/.shannon/agent, with every argument", func() {
			Expect(run("--continue", "fix the build")).To(Succeed())

			Expect(launched).NotTo(BeNil())
			Expect(launched.argv0).To(Equal(agent))
			Expect(launched.argv).To(Equal([]string{"pi", "--continue", "fix the build"}))
			Expect(launched.env).To(ContainElements(
				"PI_CODING_AGENT_DIR="+filepath.Join(home, ".shannon", "agent"),
				"PI_SKIP_VERSION_CHECK=1",
				"PATH="+filepath.Dir(agent),
			))
		})

		It("starts on Shannon's model with thinking off, updating its agent through brew", func() {
			Expect(run()).To(Succeed())

			Expect(os.ReadFile(filepath.Join(home, ".shannon", "agent", "settings.json"))).To(MatchJSON(`{
				"defaultProvider": "shannon",
				"defaultModel": "qwen3.6-35b-a3b",
				"defaultThinkingLevel": "off",
				"selfUpdateCommand": ["brew", "upgrade", "pi-coding-agent"]
			}`))
		})

		It("talks to Shannon's model as the signed-in user, through Cloudflare Access", func() {
			Expect(run()).To(Succeed())

			Expect(os.ReadFile(filepath.Join(home, ".shannon", "agent", "models.json"))).To(MatchJSON(`{"providers": {"shannon": ` + shannonProvider + `}}`))
		})

		It("leaves a models file it cannot read as it is, says which, and starts nothing", func() {
			models := filepath.Join(home, ".shannon", "agent", "models.json")
			Expect(os.MkdirAll(filepath.Dir(models), 0o700)).To(Succeed())
			Expect(os.WriteFile(models, []byte(`{"providers": {`), 0o600)).To(Succeed())

			Expect(run()).To(MatchError(ContainSubstring(models)))

			Expect(os.ReadFile(models)).To(Equal([]byte(`{"providers": {`)))
			Expect(launched).To(BeNil())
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
				"shannon": ` + shannonProvider + `
			}}`))
		})

		It("keeps settings the user has changed since", func() {
			settings := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(settings), 0o700)).To(Succeed())
			Expect(os.WriteFile(settings, []byte(`{"defaultThinkingLevel": "high"}`), 0o600)).To(Succeed())

			Expect(run()).To(Succeed())

			Expect(os.ReadFile(settings)).To(MatchJSON(`{"defaultThinkingLevel": "high"}`))
		})
	})
})
