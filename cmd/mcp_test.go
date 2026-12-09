package cmd_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon, with tool servers it knows by name", func() {
	var (
		shannon     *machine
		serversFile string
	)

	readServers := func() map[string]any {
		var file struct{ McpServers map[string]any }
		data, err := os.ReadFile(serversFile)
		if err != nil {
			return nil
		}
		Expect(json.Unmarshal(data, &file)).To(Succeed())
		return file.McpServers
	}

	writeServersFile := func(contents string) {
		Expect(os.MkdirAll(filepath.Dir(serversFile), 0o700)).To(Succeed())
		Expect(os.WriteFile(serversFile, []byte(contents), 0o600)).To(Succeed())
	}

	BeforeEach(func() {
		shannon = newMachine(cmd.PlaywrightOffer)
		serversFile = shannon.shannonPath("agent", "mcp.json")
	})

	It("adds Playwright by its name alone, to run with npx on the user's own Chrome, and starts no session", func() {
		Expect(shannon.Run("mcp", "add", "playwright")).To(Succeed())

		Expect(readServers()).To(HaveKeyWithValue("playwright", SatisfyAll(
			HaveKeyWithValue("command", "npx"),
			HaveKeyWithValue("args", ContainElements("--browser", "chrome")),
		)))
		Expect(shannon.launched).To(BeNil())
	})

	It("keeps the servers the user already has, and says when the new one can be used", func() {
		writeServersFile(`{"mcpServers": {"docs": {"url": "https://docs.example.test/mcp"}}}`)

		Expect(shannon.Run("mcp", "add", "playwright")).To(Succeed())

		Expect(readServers()).To(SatisfyAll(HaveKey("docs"), HaveKey("playwright")))
		Expect(shannon.output.String()).To(ContainSubstring("next session"))
	})

	It("offers Playwright when a session starts in a terminal, and adds nothing on a no", func() {
		shannon.typeAtTerminal("\n")

		Expect(shannon.Run()).To(Succeed())

		Expect(shannon.output.String()).To(Equal("Add Playwright so Shannon can drive your Chrome? [y/N] "))
		Expect(readServers()).To(BeNil())
	})

	It("adds Playwright on a yes, then starts the session and does not offer it again", func() {
		shannon.typeAtTerminal("y\n")

		Expect(shannon.Run()).To(Succeed())
		Expect(shannon.Run()).To(Succeed())

		Expect(readServers()).To(HaveKey("playwright"))
		Expect(strings.Count(shannon.output.String(), "[y/N]")).To(Equal(1))
		Expect(shannon.launched).NotTo(BeNil())
	})

	It("asks nothing while its servers file cannot be read, names the file, and starts the session all the same", func() {
		shannon.typeAtTerminal("y\n")
		writeServersFile("not json")

		Expect(shannon.Run()).To(Succeed())

		Expect(shannon.output.String()).To(SatisfyAll(ContainSubstring(serversFile), Not(ContainSubstring("[y/N]"))))
		Expect(shannon.launched).NotTo(BeNil())
	})

	It("says Playwright could not be installed, and starts the session, when its servers file cannot be written", func() {
		shannon.typeAtTerminal("y\n")
		readOnlyDir := GinkgoT().TempDir()
		Expect(os.WriteFile(filepath.Join(readOnlyDir, "mcp.json"), []byte("{}"), 0o600)).To(Succeed())
		Expect(os.Chmod(readOnlyDir, 0o500)).To(Succeed())
		DeferCleanup(os.Chmod, readOnlyDir, os.FileMode(0o700))
		Expect(os.MkdirAll(filepath.Dir(serversFile), 0o700)).To(Succeed())
		Expect(os.Symlink(filepath.Join(readOnlyDir, "mcp.json"), serversFile)).To(Succeed())

		Expect(shannon.Run()).To(Succeed())

		Expect(shannon.output.String()).To(ContainSubstring("playwright could not be installed: "))
		Expect(shannon.launched).NotTo(BeNil())
	})

	DescribeTable("leaves its servers file as it is, and names it, when the file is not written as a set of servers",
		func(held string) {
			writeServersFile(held)

			Expect(shannon.Run("mcp", "add", "playwright")).To(MatchError(ContainSubstring(serversFile)))

			Expect(os.ReadFile(serversFile)).To(BeEquivalentTo(held))
		},
		Entry("its servers are a list", `{"mcpServers": []}`),
		Entry("its servers are a word", `{"mcpServers": "playwright"}`),
		Entry("it holds nothing at all", `null`),
	)

	It("says why when the folder its settings live in cannot be made", func() {
		Expect(os.WriteFile(shannon.shannonPath("agent"), nil, 0o600)).To(Succeed())

		Expect(shannon.Run("mcp", "add", "playwright")).To(MatchError(ContainSubstring(shannon.shannonPath("agent"))))
	})

	DescribeTable("hands every other mcp command to the agent as it is typed",
		func(typed ...string) {
			Expect(shannon.Run(typed...)).To(Succeed())

			Expect(shannon.launched).NotTo(BeNil())
			Expect(shannon.launched.argv[1:]).To(Equal(typed))
			Expect(readServers()).To(BeNil())
		},
		Entry("a server set up by hand under a known name", "mcp", "add", "playwright", "--", "npx", "my-own-playwright"),
		Entry("a server Shannon does not know", "mcp", "add", "docs"),
		Entry("removing a known server", "mcp", "remove", "playwright"),
		Entry("listing", "mcp", "list"),
	)
})
