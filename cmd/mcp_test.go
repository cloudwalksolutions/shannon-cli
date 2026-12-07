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

var _ = Describe("shannon, with tool servers it knows by name", func() {
	var (
		home        string
		said        *bytes.Buffer
		launched    *launch
		interactive bool
		answer      string
	)

	run := func(args ...string) error {
		return cmd.Run(args, cmd.Env{
			Home:        home,
			OS:          runtime.GOOS,
			Agent:       locateAgentDir(home),
			Deployment:  example,
			Interactive: interactive,
			Stdin:       strings.NewReader(answer),
			Stdout:      said,
			Stderr:      said,
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	servers := func() map[string]any {
		var file struct{ McpServers map[string]any }
		data, err := os.ReadFile(filepath.Join(home, ".shannon", "agent", "mcp.json"))
		if err != nil {
			return nil
		}
		Expect(json.Unmarshal(data, &file)).To(Succeed())
		return file.McpServers
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		installSpyAgent(home)
		installSpyCloudflared(home)
		Expect(cmd.DeclineEveryOfferBut(home, "playwright")).To(Succeed())
		said, launched = &bytes.Buffer{}, nil
		interactive, answer = false, ""
	})

	It("adds Playwright by its name alone, set up for the user's own Chrome, and starts no session", func() {
		Expect(run("mcp", "add", "playwright")).To(Succeed())

		Expect(servers()).To(HaveKeyWithValue("playwright", HaveKeyWithValue("command", "npx")))
		Expect(launched).To(BeNil())
	})

	It("keeps the servers the user already has, and says when the new one can be used", func() {
		path := filepath.Join(home, ".shannon", "agent", "mcp.json")
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(`{"mcpServers": {"docs": {"url": "https://docs.example.test/mcp"}}}`), 0o600)).To(Succeed())

		Expect(run("mcp", "add", "playwright")).To(Succeed())

		Expect(servers()).To(SatisfyAll(HaveKey("docs"), HaveKey("playwright")))
		Expect(said.String()).To(ContainSubstring("next session"))
	})

	It("offers Playwright once when a session starts in a terminal, and remembers a no", func() {
		interactive, answer = true, "\n"

		Expect(run()).To(Succeed())
		Expect(run()).To(Succeed())

		Expect(said.String()).To(Equal("Add Playwright so Shannon can drive your Chrome? [y/N] "))
		Expect(servers()).To(BeNil())
	})

	It("adds Playwright on a yes, then starts the session and does not offer it again", func() {
		interactive, answer = true, "y\n"

		Expect(run()).To(Succeed())
		Expect(run()).To(Succeed())

		Expect(servers()).To(HaveKey("playwright"))
		Expect(strings.Count(said.String(), "[y/N]")).To(Equal(1))
		Expect(launched).NotTo(BeNil())
	})

	It("says why, and starts the session all the same, when a yes cannot be carried out", func() {
		interactive, answer = true, "y\n"
		path := filepath.Join(home, ".shannon", "agent", "mcp.json")
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte("not json"), 0o600)).To(Succeed())

		Expect(run()).To(Succeed())

		Expect(said.String()).To(ContainSubstring("playwright could not be added: " + path))
		Expect(launched).NotTo(BeNil())
	})

	It("says why when the folder its settings live in cannot be made", func() {
		Expect(os.WriteFile(filepath.Join(home, ".shannon", "agent"), nil, 0o600)).To(Succeed())

		Expect(run("mcp", "add", "playwright")).To(MatchError(ContainSubstring("agent")))
	})

	DescribeTable("hands every other mcp command to the agent as it is typed",
		func(typed ...string) {
			Expect(run(typed...)).To(Succeed())

			Expect(launched).NotTo(BeNil())
			Expect(launched.argv[1:]).To(Equal(typed))
			Expect(servers()).To(BeNil())
		},
		Entry("a server set up by hand under a known name", "mcp", "add", "playwright", "--", "npx", "my-own-playwright"),
		Entry("a server Shannon does not know", "mcp", "add", "docs"),
		Entry("removing a known server", "mcp", "remove", "playwright"),
		Entry("listing", "mcp", "list"),
	)
})
