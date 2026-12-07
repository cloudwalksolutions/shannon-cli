package cmd_test

import (
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("a question shannon asks once at start", func() {
	var shannon *machine

	BeforeEach(func() { shannon = aMachineSetUpForShannon(cmd.PlaywrightOffer) })

	DescribeTable("is taken as a yes",
		func(typed string) {
			shannon.atTheTerminalTypes(typed)

			Expect(shannon.Run()).To(Succeed())

			Expect(shannon.shannonsFile("agent", "mcp.json")).To(BeAnExistingFile())
		},
		Entry("for y", "y\n"),
		Entry("for yes", "yes\n"),
		Entry("for Yes with spaces round it", "  Yes \n"),
	)

	DescribeTable("is asked again next time when the answer was neither a yes nor a no",
		func(typed string) {
			shannon.atTheTerminalTypes(typed)

			Expect(shannon.Run()).To(Succeed())
			Expect(shannon.Run()).To(Succeed())

			Expect(strings.Count(shannon.said.String(), "[y/N]")).To(Equal(2))
		},
		Entry("the input ended, as with Ctrl-D", ""),
		Entry("something else was typed", "what is this\n"),
	)

	DescribeTable("is not asked again after a no",
		func(typed string) {
			shannon.atTheTerminalTypes(typed)

			Expect(shannon.Run()).To(Succeed())
			Expect(shannon.Run()).To(Succeed())

			Expect(strings.Count(shannon.said.String(), "[y/N]")).To(Equal(1))
		},
		Entry("just Enter", "\n"),
		Entry("n", "n\n"),
		Entry("No", "No\n"),
	)
})
