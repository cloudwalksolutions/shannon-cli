package cmd_test

import (
	"path/filepath"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

var _ = Describe("a shannon command that takes no arguments", func() {
	DescribeTable("refuses one it is given, naming it, and does nothing",
		func(typed ...string) {
			shannon := aMachineSetUpForShannon()
			shannon.Project = GinkgoT().TempDir()

			Expect(shannon.Run(typed...)).To(MatchError(ContainSubstring(typed[len(typed)-1])))

			Expect(shannon.launched).To(BeNil())
			Expect(shannon.said.String()).To(BeEmpty())
			Expect(filepath.Join(shannon.Project, "AGENTS.md")).NotTo(BeAnExistingFile())
		},
		Entry("init", "init", "--help"),
		Entry("update", "update", "--dry-run"),
		Entry("login", "login", "now"),
		Entry("token", "token", "--json"),
		Entry("its version", "--version", "please"),
	)
})
