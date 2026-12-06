package cmd_test

import (
	"bytes"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon init", func() {
	var (
		home     string
		project  string
		stdout   bytes.Buffer
		launched *launch
	)

	initProjectAnswering := func(typed string, interactive bool) error {
		return cmd.Run([]string{"init"}, cmd.Env{
			Home:        home,
			Project:     project,
			OS:          runtime.GOOS,
			Agent:       locateAgentDir(home),
			Deployment:  example,
			Interactive: interactive,
			Stdin:       strings.NewReader(typed),
			Stdout:      &stdout,
			Stderr:      &stdout,
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	initProject := func() error {
		return initProjectAnswering("", false)
	}

	has := func(name, contents string) {
		path := filepath.Join(project, name)
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(contents), 0o600)).To(Succeed())
	}

	read := func(name string) string {
		data, err := os.ReadFile(filepath.Join(project, name))
		Expect(err).NotTo(HaveOccurred())
		return string(data)
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		project = GinkgoT().TempDir()
		stdout.Reset()
		launched = nil
	})

	DescribeTable("says why it could not write a file, and offers no session",
		func(arrange func(), file string) {
			arrange()

			err := initProjectAnswering("y\n", true)

			Expect(err).To(MatchError(ContainSubstring(file)))
			Expect(stdout.String()).NotTo(ContainSubstring("Fill in AGENTS.md"))
			Expect(launched).To(BeNil())
		},
		Entry("when a file sits where its .pi folder belongs",
			func() {
				has("go.mod", "module example.test/app\n")
				has(".pi", "")
			},
			".pi",
		),
		Entry("when a folder sits where AGENTS.md belongs, and CLAUDE.md has something to move into it",
			func() {
				has("AGENTS.md/notes.txt", "")
				has("CLAUDE.md", "Always run the linter.\n")
			},
			"AGENTS.md",
		),
	)

	It("offers to fill in AGENTS.md, and on a yes starts a session on its init prompt", func() {
		agent := installMockAgent(home)
		installMockCloudflared(home)

		Expect(initProjectAnswering("\n", true)).To(Succeed())

		Expect(stdout.String()).To(HaveSuffix("Fill in AGENTS.md with Shannon now? [Y/n] "))
		Expect(launched).NotTo(BeNil())
		Expect(launched.argv0).To(Equal(agent))
		Expect(launched.argv).To(Equal([]string{"pi", "/init"}))
	})

	DescribeTable("starts no session when the offer is turned down",
		func(typed string) {
			installMockAgent(home)
			installMockCloudflared(home)

			Expect(initProjectAnswering(typed, true)).To(Succeed())

			Expect(launched).To(BeNil())
		},
		Entry("with n", "n\n"),
		Entry("with No", "No\n"),
		Entry("when the input ends without an answer", ""),
	)

	DescribeTable("gives the project a runner for each way of testing it that it finds",
		func(files map[string]string, runners string) {
			for name, contents := range files {
				has(name, contents)
			}

			Expect(initProject()).To(Succeed())

			Expect(read(".pi/test-runners.json")).To(MatchJSON(`{"runners": ` + runners + `}`))
			Expect(stdout.String()).To(ContainSubstring("Wrote .pi/test-runners.json\n"))
		},
		Entry("a Go module",
			map[string]string{"go.mod": "module example.test/app\n"},
			`[{"name": "go test", "command": ["go", "test", "./..."]}]`,
		),
		Entry("a Node package: its test, lint and typecheck scripts, in the file's order, and no others",
			map[string]string{"package.json": `{"scripts": {
				"build": "tsc", "test": "vitest", "test:e2e": "cypress run", "lint": "biome check", "typecheck": "tsc --noEmit", "testing": "x"
			}}`},
			`[
				{"name": "test", "command": ["npm", "run", "test"]},
				{"name": "test:e2e", "command": ["npm", "run", "test:e2e"]},
				{"name": "lint", "command": ["npm", "run", "lint"]},
				{"name": "typecheck", "command": ["npm", "run", "typecheck"]}
			]`,
		),
		Entry("a Node package locked by pnpm, run with pnpm",
			map[string]string{"package.json": `{"scripts": {"test": "vitest"}}`, "pnpm-lock.yaml": ""},
			`[{"name": "test", "command": ["pnpm", "run", "test"]}]`,
		),
		Entry("a Node package locked by yarn, run with yarn",
			map[string]string{"package.json": `{"scripts": {"test": "vitest"}}`, "yarn.lock": ""},
			`[{"name": "test", "command": ["yarn", "run", "test"]}]`,
		),
		Entry("a Node package locked by bun, run with bun",
			map[string]string{"package.json": `{"scripts": {"test": "vitest"}}`, "bun.lock": ""},
			`[{"name": "test", "command": ["bun", "run", "test"]}]`,
		),
		Entry("nothing from a package.json it cannot read as JSON",
			map[string]string{"go.mod": "module example.test/app\n", "package.json": `{"scripts": {`},
			`[{"name": "go test", "command": ["go", "test", "./..."]}]`,
		),
		Entry("nothing from a package.json whose scripts are not a set of named scripts",
			map[string]string{"go.mod": "module example.test/app\n", "package.json": `{"scripts": ["test"]}`},
			`[{"name": "go test", "command": ["go", "test", "./..."]}]`,
		),
		Entry("a Rust crate",
			map[string]string{"Cargo.toml": "[package]\n"},
			`[{"name": "cargo test", "command": ["cargo", "test"]}]`,
		),
		Entry("a Python project, once however many of its files say so",
			map[string]string{"pyproject.toml": "[tool.pytest.ini_options]\n", "pytest.ini": "[pytest]\n", "conftest.py": ""},
			`[{"name": "pytest", "command": ["pytest"]}]`,
		),
		Entry("a Maven project",
			map[string]string{"pom.xml": "<project/>"},
			`[{"name": "mvn test", "command": ["mvn", "test"]}]`,
		),
		Entry("an Elixir project",
			map[string]string{"mix.exs": ""},
			`[{"name": "mix test", "command": ["mix", "test"]}]`,
		),
		Entry("a Swift package",
			map[string]string{"Package.swift": ""},
			`[{"name": "swift test", "command": ["swift", "test"]}]`,
		),
		Entry("a Deno project",
			map[string]string{"deno.jsonc": "{}"},
			`[{"name": "deno test", "command": ["deno", "test"]}]`,
		),
		Entry("a PHP project set up for PHPUnit",
			map[string]string{"phpunit.xml.dist": "<phpunit/>"},
			`[{"name": "phpunit", "command": ["vendor/bin/phpunit"]}]`,
		),
		Entry("a Ruby project set up for RSpec",
			map[string]string{".rspec": "--require spec_helper\n"},
			`[{"name": "rspec", "command": ["bundle", "exec", "rspec"]}]`,
		),
		Entry("a .NET solution, whatever it is called",
			map[string]string{"Billing.sln": ""},
			`[{"name": "dotnet test", "command": ["dotnet", "test"]}]`,
		),
		Entry("a Gradle project, through its own wrapper",
			map[string]string{"build.gradle.kts": "", "gradlew": ""},
			`[{"name": "gradle test", "command": ["./gradlew", "test"]}]`,
		),
		Entry("a Python project whose pyproject.toml configures pytest",
			map[string]string{"pyproject.toml": "[tool.pytest.ini_options]\naddopts = \"-q\"\n"},
			`[{"name": "pytest", "command": ["pytest"]}]`,
		),
		Entry("no pytest for a Python project that does not say it uses it",
			map[string]string{"go.mod": "module example.test/app\n", "pyproject.toml": "[tool.poetry]\n"},
			`[{"name": "go test", "command": ["go", "test", "./..."]}]`,
		),
		Entry("a Makefile with a test target, beside whatever else it finds",
			map[string]string{"go.mod": "module example.test/app\n", "Makefile": "build:\n\tgo build\n\ntest: build\n\tgo test ./...\n"},
			`[
				{"name": "go test", "command": ["go", "test", "./..."]},
				{"name": "make test", "command": ["make", "test"]}
			]`,
		),
	)

	It("writes an AGENTS.md that points at where to look in the project, and copies nothing out of it", func() {
		project = filepath.Join(project, "billing-api")
		has("go.mod", "module example.test/billing\n")
		has("Makefile", "test:\n\tgo test ./...\n")
		has("README.md", "# Billing\n")

		Expect(initProject()).To(Succeed())

		Expect(read("AGENTS.md")).To(SatisfyAll(
			HavePrefix("# billing-api\n"),
			ContainSubstring("`.pi/test-runners.json`"),
			ContainSubstring("`README.md`"),
			ContainSubstring("`go.mod`"),
			ContainSubstring("`Makefile`"),
			Not(ContainSubstring("go test")),
		))
		Expect(stdout.String()).To(ContainSubstring("Wrote AGENTS.md\n"))
	})

	It("writes no heading it has nothing to put under", func() {
		project = filepath.Join(project, "scratch")
		Expect(os.MkdirAll(project, 0o700)).To(Succeed())

		Expect(initProject()).To(Succeed())

		Expect(read("AGENTS.md")).To(SatisfyAll(HavePrefix("# scratch\n"), Not(ContainSubstring("\n## "))))
	})

	It("points at a Node, Rust or Python project's own manifest, and at what CI runs", func() {
		has("package.json", "{}")
		has("Cargo.toml", "[package]\n")
		has("pyproject.toml", "[project]\n")
		has(".github/workflows/ci.yml", "on: push\n")

		Expect(initProject()).To(Succeed())

		Expect(read("AGENTS.md")).To(SatisfyAll(
			ContainSubstring("`package.json`"),
			ContainSubstring("`Cargo.toml`"),
			ContainSubstring("`pyproject.toml`"),
			ContainSubstring("`.github/workflows`"),
		))
	})

	It("moves what a CLAUDE.md says into AGENTS.md, after the project's own, and leaves CLAUDE.md linking to it", func() {
		has("AGENTS.md", "# Ours\n")
		has("CLAUDE.md", "Always run the linter.\n")

		Expect(initProject()).To(Succeed())

		Expect([]string{read("AGENTS.md"), read("CLAUDE.md")}).To(Equal([]string{
			"# Ours\n\nAlways run the linter.\n",
			"@AGENTS.md\n",
		}))
		Expect(stdout.String()).To(ContainSubstring("Moved what CLAUDE.md said into AGENTS.md, and linked it there\n"))
	})

	It("gives a project that uses Claude without a CLAUDE.md one that links to AGENTS.md, and no other project one", func() {
		has(".claude/settings.json", "{}")

		Expect(initProject()).To(Succeed())
		withClaude := read("CLAUDE.md")
		said := stdout.String()
		project = GinkgoT().TempDir()
		Expect(initProject()).To(Succeed())

		Expect(withClaude).To(Equal("@AGENTS.md\n"))
		Expect(said).To(ContainSubstring("Wrote CLAUDE.md\n"))
		Expect(filepath.Join(project, "CLAUDE.md")).NotTo(BeAnExistingFile())
	})

	It("changes nothing the second time it runs in a project that uses Claude", func() {
		has("go.mod", "module example.test/app\n")
		has("CLAUDE.md", "Always run the linter.\n")
		Expect(initProject()).To(Succeed())
		afterTheFirst := []string{read("AGENTS.md"), read("CLAUDE.md")}
		stdout.Reset()

		Expect(initProject()).To(Succeed())

		Expect([]string{read("AGENTS.md"), read("CLAUDE.md")}).To(Equal(afterTheFirst))
		Expect(stdout.String()).NotTo(ContainSubstring("CLAUDE.md"))
	})

	It("leaves a runners file and an AGENTS.md that are already there, and says so", func() {
		has("go.mod", "module example.test/app\n")
		has(".pi/test-runners.json", `{"runners": []}`)
		has("AGENTS.md", "# Ours\n")

		Expect(initProject()).To(Succeed())

		Expect([]string{read(".pi/test-runners.json"), read("AGENTS.md")}).To(Equal([]string{`{"runners": []}`, "# Ours\n"}))
		Expect(stdout.String()).To(Equal(
			"Kept .pi/test-runners.json, which was already there\nKept AGENTS.md, which was already there\n",
		))
	})

	It("writes no runners file when it finds no way to test the project, and says so", func() {
		has("Makefile", "testdata:\n\tmkdir testdata\n")

		Expect(initProject()).To(Succeed())

		Expect(filepath.Join(project, ".pi", "test-runners.json")).NotTo(BeAnExistingFile())
		Expect(stdout.String()).To(ContainSubstring("Found no test commands, so wrote no .pi/test-runners.json\n"))
	})
})
