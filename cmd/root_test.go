package cmd_test

import (
	"os"
	"path/filepath"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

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

	exec := func(argv0 string, argv, env []string) error {
		launched = &launch{argv0, argv, env}
		return nil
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
			err := cmd.Run(nil, home, exec)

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

				Expect(cmd.Run(nil, home, exec)).NotTo(Succeed())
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
			Expect(cmd.Run([]string{"--continue", "fix the build"}, home, exec)).To(Succeed())

			Expect(launched).NotTo(BeNil())
			Expect(launched.argv0).To(Equal(agent))
			Expect(launched.argv).To(Equal([]string{"pi", "--continue", "fix the build"}))
			Expect(launched.env).To(ContainElements(
				"PI_CODING_AGENT_DIR="+filepath.Join(home, ".shannon", "agent"),
				"PI_SKIP_VERSION_CHECK=1",
				"PATH="+filepath.Dir(agent),
			))
		})

		It("starts with thinking off, updating its agent through brew", func() {
			Expect(cmd.Run(nil, home, exec)).To(Succeed())

			Expect(os.ReadFile(filepath.Join(home, ".shannon", "agent", "settings.json"))).To(MatchJSON(`{
				"defaultThinkingLevel": "off",
				"selfUpdateCommand": ["brew", "upgrade", "pi-coding-agent"]
			}`))
		})

		It("keeps settings the user has changed since", func() {
			settings := filepath.Join(home, ".shannon", "agent", "settings.json")
			Expect(os.MkdirAll(filepath.Dir(settings), 0o700)).To(Succeed())
			Expect(os.WriteFile(settings, []byte(`{"defaultThinkingLevel": "high"}`), 0o600)).To(Succeed())

			Expect(cmd.Run(nil, home, exec)).To(Succeed())

			Expect(os.ReadFile(settings)).To(MatchJSON(`{"defaultThinkingLevel": "high"}`))
		})
	})
})
