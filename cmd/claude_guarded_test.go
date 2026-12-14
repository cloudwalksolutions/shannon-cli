package cmd_test

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

func readResearchTools() string {
	var defaults struct{ Research struct{ Tools string } }
	held, err := os.ReadFile(filepath.Join("agent", "extensions", "claude-code", "defaults.json"))
	Expect(err).NotTo(HaveOccurred())
	Expect(json.Unmarshal(held, &defaults)).To(Succeed())
	Expect(defaults.Research.Tools).NotTo(BeEmpty())
	return defaults.Research.Tools
}

var _ = Describe("the Claude Code that Shannon's agent hands edits to", func() {
	var shannon *machine

	readDenials := func() []string {
		var settings struct{ Permissions struct{ Deny []string } }
		held, err := os.ReadFile(shannon.shannonPath("bin", "claude-denials.json"))
		Expect(err).NotTo(HaveOccurred())
		Expect(json.Unmarshal(held, &settings)).To(Succeed())
		return settings.Permissions.Deny
	}

	BeforeEach(func() { shannon = newMachine() })

	It("is denied reading and editing wherever Shannon's own agent is, at any depth and under the home folder", func() {
		Expect(shannon.Run()).To(Succeed())

		Expect(readDenials()).To(ContainElements(
			"Read(**/*.env)", "Edit(**/*.env)",
			"Read(**/secrets/**)", "Edit(**/secrets/**)",
			"Read(~/.ssh/**)", "Edit(~/.ssh/**)",
		))
	})

	It("is started through a launcher of Shannon's that passes every argument on and adds those denials", func() {
		if runtime.GOOS == "windows" {
			Skip("the launcher is a batch file there")
		}
		installSpyTool("claude")
		calls := filepath.Join(GinkgoT().TempDir(), "calls")
		script, _ := json.Marshal(map[string]any{"Log": calls})
		Expect(os.WriteFile(calls+".json", script, 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", calls+".json")
		Expect(shannon.Run()).To(Succeed())

		Expect(exec.Command(shannon.shannonPath("bin", "claude-guarded"), "-p", "--tools", "Read,Write").Run()).To(Succeed())

		Expect(os.ReadFile(calls)).To(BeEquivalentTo(
			"-p --tools Read,Write --settings " + shannon.shannonPath("bin", "claude-denials.json") + "\n",
		))
	})

	It("is started for research through a launcher that also gives it the tools that only read", func() {
		if runtime.GOOS == "windows" {
			Skip("the launcher is a batch file there")
		}
		installSpyTool("claude")
		calls := filepath.Join(GinkgoT().TempDir(), "calls")
		script, _ := json.Marshal(map[string]any{"Log": calls})
		Expect(os.WriteFile(calls+".json", script, 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", calls+".json")
		Expect(shannon.Run()).To(Succeed())

		Expect(exec.Command(shannon.shannonPath("bin", "claude-guarded-reader"), "-p", "--tools", "").Run()).To(Succeed())

		Expect(os.ReadFile(calls)).To(BeEquivalentTo(
			"-p --tools  --tools " + readResearchTools() + " --settings " + shannon.shannonPath("bin", "claude-denials.json") + "\n",
		))
	})

	It("is not left unguarded: when the denials cannot be written, the session does not start and the file is named", func() {
		blocked := shannon.shannonPath("bin", "claude-denials.json")
		Expect(os.MkdirAll(filepath.Join(blocked, "taken"), 0o700)).To(Succeed())

		Expect(shannon.Run()).To(MatchError(ContainSubstring(blocked)))

		Expect(shannon.launched).To(BeNil())
	})

	It("does not start a session when a launcher cannot be written, and names it", func() {
		blocked := shannon.shannonPath("bin", "claude-guarded-reader")
		Expect(os.MkdirAll(filepath.Join(blocked, "taken"), 0o700)).To(Succeed())

		Expect(shannon.Run()).To(MatchError(ContainSubstring(blocked)))

		Expect(shannon.launched).To(BeNil())
	})

	It("is found by the agent, which is started with Shannon's own tools first on its path and the user's after", func() {
		GinkgoT().Setenv("PATH", "/the/users/own")

		Expect(shannon.Run()).To(Succeed())

		Expect(shannon.launched.env).To(ContainElement(
			"PATH=" + shannon.shannonPath("bin") + string(os.PathListSeparator) + "/the/users/own",
		))
		Expect(shannon.launched.env).NotTo(ContainElement("PATH=/the/users/own"))
	})

	It("gets a batch launcher on Windows, doing the same", func() {
		shannon.OS = "windows"
		installSpyAgentFor(shannon.Home, "windows")
		installSpyCloudflaredFor(shannon.Home, "windows")

		Expect(shannon.Run()).To(Succeed())

		Expect(os.ReadFile(shannon.shannonPath("bin", "claude-guarded.cmd"))).To(BeEquivalentTo(
			"@claude %* --settings \"" + shannon.shannonPath("bin", "claude-denials.json") + "\"\r\n",
		))
	})
})
