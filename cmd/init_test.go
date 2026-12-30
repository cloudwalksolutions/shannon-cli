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

	runInitWithInput := func(input string, interactive bool) error {
		return cmd.Run([]string{"init"}, cmd.Env{
			Home:        home,
			Project:     project,
			OS:          runtime.GOOS,
			Agent:       locateAgentDir(home),
			Deployment:  exampleDeployment,
			Interactive: interactive,
			Stdin:       strings.NewReader(input),
			Stdout:      &stdout,
			Stderr:      &stdout,
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	runInit := func() error {
		return runInitWithInput("", false)
	}

	writeFile := func(name, contents string) {
		path := filepath.Join(project, name)
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(contents), 0o600)).To(Succeed())
	}

	readFile := func(name string) string {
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

			err := runInitWithInput("y\n", true)

			Expect(err).To(MatchError(ContainSubstring(file)))
			Expect(stdout.String()).NotTo(SatisfyAny(
				ContainSubstring("Fill in AGENTS.md"),
				ContainSubstring("Wrote "+file),
				ContainSubstring("Moved"),
			))
			Expect(launched).To(BeNil())
		},
		Entry("when a folder sits where CLAUDE.md belongs",
			func() { writeFile("CLAUDE.md/notes.txt", "") },
			"CLAUDE.md",
		),
		Entry("when AGENTS.md is there but cannot be read, and CLAUDE.md has something to move into it",
			func() {
				writeFile("AGENTS.md", "# Ours\n")
				writeFile("CLAUDE.md", "Always run the linter.\n")
				Expect(os.Chmod(filepath.Join(project, "AGENTS.md"), 0o200)).To(Succeed())
				DeferCleanup(func() {
					Expect(os.Chmod(filepath.Join(project, "AGENTS.md"), 0o600)).To(Succeed())
					Expect(readFile("AGENTS.md")).To(Equal("# Ours\n"))
				})
			},
			"AGENTS.md",
		),
		Entry("when a file sits where its .shannon folder belongs",
			func() {
				writeFile("go.mod", "module example.test/app\n")
				writeFile(".shannon", "")
			},
			".shannon",
		),
		Entry("when a folder sits where AGENTS.md belongs, and CLAUDE.md has something to move into it",
			func() {
				writeFile("AGENTS.md/notes.txt", "")
				writeFile("CLAUDE.md", "Always run the linter.\n")
			},
			"AGENTS.md",
		),
	)

	DescribeTable("keeps what a project already has, whatever its folder is called",
		func(folder string) {
			project = filepath.Join(project, folder)
			writeFile("AGENTS.md", "# Ours\n")
			writeFile(".shannon/test-runners.json", `{"runners": []}`)
			writeFile("Billing.sln", "")

			Expect(runInit()).To(Succeed())

			Expect(readFile("AGENTS.md")).To(Equal("# Ours\n"))
			Expect(readFile(".shannon/test-runners.json")).To(MatchJSON(`{"runners": []}`))
		},
		Entry("with brackets", "[draft] app"),
		Entry("with a star", "app*"),
		Entry("with a question mark", "app?"),
	)

	It("finds a solution file by its ending in a folder whose name has brackets", func() {
		project = filepath.Join(project, "[draft] app")
		writeFile("Billing.sln", "")

		Expect(runInit()).To(Succeed())

		Expect(readFile(".shannon/test-runners.yaml")).To(ContainSubstring("dotnet"))
	})

	Describe("its offer of a session", func() {
		It("offers to fill in AGENTS.md, the project's programs and its test runners, and on a yes starts a session on its init prompt", func() {
			agent := installSpyAgent(home)
			installSpyCloudflared(home)
			Expect(cmd.DeclineOffersExcept(home)).To(Succeed())

			Expect(runInitWithInput("\n", true)).To(Succeed())

			Expect(stdout.String()).To(HaveSuffix("Fill in AGENTS.md, the project's programs and its test runners with Shannon now? [Y/n] "))
			Expect(launched).NotTo(BeNil())
			Expect(launched.argv0).To(Equal(agent))
			Expect(launched.argv).To(Equal([]string{"pi", "/init"}))
		})

		DescribeTable("starts no session when the offer is turned down",
			func(input string) {
				installSpyAgent(home)
				installSpyCloudflared(home)

				Expect(runInitWithInput(input, true)).To(Succeed())

				Expect(launched).To(BeNil())
			},
			Entry("with n", "n\n"),
			Entry("with No", "No\n"),
			Entry("when the input ends without an answer", ""),
		)
	})

	DescribeTable("gives the project a runner for each way of testing it that it finds",
		func(files map[string]string, runners string) {
			for name, contents := range files {
				writeFile(name, contents)
			}

			Expect(runInit()).To(Succeed())

			Expect(readFile(".shannon/test-runners.yaml")).To(MatchYAML(`{"runners": ` + runners + `}`))
			Expect(stdout.String()).To(ContainSubstring("Wrote .shannon/test-runners.yaml\n"))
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
		Entry("nothing from hidden folders, from folders that hold what was installed or built, or from more than two folders down",
			map[string]string{
				"go.mod":                             "module example.test/app\n",
				"node_modules/left-pad/package.json": `{"scripts": {"test": "tape"}}`,
				".cache/app/go.mod":                  "module example.test/cached\n",
				"vendor/tool/Cargo.toml":             "",
				"dist/package.json":                  `{"scripts": {"lint": "eslint"}}`,
				"apps/web/examples/package.json":     `{"scripts": {"test": "vitest"}}`,
			},
			`[{"name": "go test", "command": ["go", "test", "./..."]}]`,
		),
		Entry("each part of the project up to two folders down, named after its folder and run there",
			map[string]string{
				"src/api/go.mod":         "module example.test/api\n",
				"src/react/package.json": `{"scripts": {"test": "vitest", "lint": "eslint ."}}`,
				"src/react/yarn.lock":    "",
			},
			`[
				{"name": "api go test", "command": ["go", "test", "./..."], "cwd": "src/api"},
				{"name": "react test", "command": ["yarn", "run", "test"], "cwd": "src/react"},
				{"name": "react lint", "command": ["yarn", "run", "lint"], "cwd": "src/react"}
			]`,
		),
		Entry("parts whose folders share a name, each named by its whole path so no two runners share one",
			map[string]string{
				"apps/api/go.mod":     "module example.test/app\n",
				"services/api/go.mod": "module example.test/service\n",
			},
			`[
				{"name": "apps/api go test", "command": ["go", "test", "./..."], "cwd": "apps/api"},
				{"name": "services/api go test", "command": ["go", "test", "./..."], "cwd": "services/api"}
			]`,
		),
	)

	Describe("AGENTS.md and CLAUDE.md", func() {
		DescribeTable("leaves both files as they are when one is a link to the other, since they are one file already",
			func(real, link string) {
				writeFile(real, "# Ours\n")
				Expect(os.Symlink(real, filepath.Join(project, link))).To(Succeed())

				Expect(runInit()).To(Succeed())

				Expect(readFile(real)).To(Equal("# Ours\n"))
				Expect(os.Readlink(filepath.Join(project, link))).To(Equal(real))
				Expect(stdout.String()).NotTo(ContainSubstring("Moved"))
			},
			Entry("CLAUDE.md linked to AGENTS.md", "AGENTS.md", "CLAUDE.md"),
			Entry("AGENTS.md linked to CLAUDE.md", "CLAUDE.md", "AGENTS.md"),
		)

		It("moves what CLAUDE.md said only once, however often it is run after a move that could not finish", func() {
			writeFile("AGENTS.md", "# Ours\n")
			writeFile("CLAUDE.md", "Always run the linter.\n")
			Expect(os.Chmod(filepath.Join(project, "CLAUDE.md"), 0o400)).To(Succeed())
			Expect(runInit()).NotTo(Succeed())
			Expect(os.Chmod(filepath.Join(project, "CLAUDE.md"), 0o600)).To(Succeed())

			Expect(runInit()).To(Succeed())

			Expect(strings.Count(readFile("AGENTS.md"), "Always run the linter.")).To(Equal(1))
			Expect(readFile("CLAUDE.md")).To(Equal("@AGENTS.md\n"))
		})

		It("gives a project without one an AGENTS.md, and says so", func() {
			Expect(runInit()).To(Succeed())

			Expect(filepath.Join(project, "AGENTS.md")).To(BeAnExistingFile())
			Expect(stdout.String()).To(ContainSubstring("Wrote AGENTS.md\n"))
		})

		It("moves what a CLAUDE.md says into AGENTS.md, after the project's own, and leaves CLAUDE.md linking to it", func() {
			writeFile("AGENTS.md", "# Ours\n")
			writeFile("CLAUDE.md", "Always run the linter.\n")

			Expect(runInit()).To(Succeed())

			Expect([]string{readFile("AGENTS.md"), readFile("CLAUDE.md")}).To(Equal([]string{
				"# Ours\n\nAlways run the linter.\n",
				"@AGENTS.md\n",
			}))
			Expect(stdout.String()).To(ContainSubstring("Moved what CLAUDE.md said into AGENTS.md, and linked it there\n"))
		})

		It("gives a project that uses Claude without a CLAUDE.md one that links to AGENTS.md, and no other project one", func() {
			writeFile(".claude/settings.json", "{}")

			Expect(runInit()).To(Succeed())
			claudeContents := readFile("CLAUDE.md")
			output := stdout.String()
			project = GinkgoT().TempDir()
			Expect(runInit()).To(Succeed())

			Expect(claudeContents).To(Equal("@AGENTS.md\n"))
			Expect(output).To(ContainSubstring("Wrote CLAUDE.md\n"))
			Expect(filepath.Join(project, "CLAUDE.md")).NotTo(BeAnExistingFile())
		})

		It("changes nothing the second time it runs in a project that uses Claude", func() {
			writeFile("go.mod", "module example.test/app\n")
			writeFile("CLAUDE.md", "Always run the linter.\n")
			Expect(runInit()).To(Succeed())
			afterFirstRun := []string{readFile("AGENTS.md"), readFile("CLAUDE.md")}
			stdout.Reset()

			Expect(runInit()).To(Succeed())

			Expect([]string{readFile("AGENTS.md"), readFile("CLAUDE.md")}).To(Equal(afterFirstRun))
			Expect(stdout.String()).NotTo(ContainSubstring("CLAUDE.md"))
		})
	})

	Describe("what it leaves unwritten", func() {
		It("leaves a runners file and an AGENTS.md that are already there, and says so", func() {
			writeFile("go.mod", "module example.test/app\n")
			writeFile(".shannon/test-runners.json", `{"runners": []}`)
			writeFile("AGENTS.md", "# Ours\n")

			Expect(runInit()).To(Succeed())

			Expect([]string{readFile(".shannon/test-runners.json"), readFile("AGENTS.md")}).To(Equal([]string{`{"runners": []}`, "# Ours\n"}))
			Expect(strings.Split(stdout.String(), "\n")).To(Equal([]string{
				"Kept .shannon/test-runners.json, which was already there",
				"Found no servers or jobs, so wrote no .shannon/programs.yaml",
				"Kept AGENTS.md, which was already there",
				"",
			}))
		})

		It("writes no runners file when it finds no way to test the project, and says so", func() {
			writeFile("Makefile", "testdata:\n\tmkdir testdata\n")

			Expect(runInit()).To(Succeed())

			Expect(filepath.Join(project, ".shannon", "test-runners.yaml")).NotTo(BeAnExistingFile())
			Expect(stdout.String()).To(ContainSubstring("Found no test commands, so wrote no .shannon/test-runners.yaml\n"))
		})

		It("writes no programs file for a project whose only way to run is under names its team chose, and says so", func() {
			writeFile("Makefile", "run:\n\tgo run .\nwatch:\ndb-up:\ndb-down:\nmigrate:\nbuild:\n")
			writeFile("justfile", "dev:\n\tcargo run\n")

			Expect(runInit()).To(Succeed())

			Expect(filepath.Join(project, ".shannon", "programs.yaml")).NotTo(BeAnExistingFile())
			Expect(stdout.String()).To(ContainSubstring("Found no servers or jobs, so wrote no .shannon/programs.yaml\n"))
		})
	})

	DescribeTable("leaves the programs a project already lists, and says so",
		func(file string) {
			writeFile("Makefile", "run:\n\tgo run .\n")
			writeFile(file, "{}")

			Expect(runInit()).To(Succeed())

			Expect(readFile(file)).To(Equal("{}"))
			Expect(stdout.String()).To(ContainSubstring("Kept " + file + ", which was already there\n"))
		},
		Entry("as YAML", ".shannon/programs.yaml"),
		Entry("as JSON", ".shannon/programs.json"),
	)

	DescribeTable("lists the servers and jobs that a tool's own conventions name",
		func(files map[string]string, programs string) {
			for name, contents := range files {
				writeFile(name, contents)
			}

			Expect(runInit()).To(Succeed())

			Expect(readFile(".shannon/programs.yaml")).To(MatchYAML(programs))
			Expect(stdout.String()).To(ContainSubstring("Wrote .shannon/programs.yaml\n"))
		},
		Entry("a package: the script that serves while developing before the one that starts, and the one that builds, run with the package's manager",
			map[string]string{
				"package.json": `{"scripts": {"start": "vite preview", "dev": "vite", "build": "vite build", "test": "vitest"}}`,
				"yarn.lock":    "",
			},
			`{
				"servers": [{"name": "dev", "command": ["yarn", "run", "dev"]}],
				"jobs": [{"name": "build", "command": ["yarn", "run", "build"]}]
			}`,
		),
		Entry("each part of the project up to two folders down, named after its folder and run there",
			map[string]string{
				"api/package.json":               `{"scripts": {"start": "node ."}}`,
				"apps/web/package.json":          `{"scripts": {"dev": "vite", "build": "vite build"}}`,
				"apps/web/pnpm-lock.yaml":        "",
				"apps/web/examples/package.json": `{"scripts": {"dev": "vite"}}`,
				"apps/notes.txt":                 "",
			},
			`{
				"servers": [
					{"name": "api start", "command": ["npm", "run", "start"], "cwd": "api"},
					{"name": "web dev", "command": ["pnpm", "run", "dev"], "cwd": "apps/web"}
				],
				"jobs": [{"name": "web build", "command": ["pnpm", "run", "build"], "cwd": "apps/web"}]
			}`,
		),
		Entry("nothing from hidden folders or from folders that hold what was installed or built",
			map[string]string{
				"package.json":                       `{"scripts": {"start": "node ."}}`,
				"node_modules/left-pad/package.json": `{"scripts": {"start": "node ."}}`,
				"web/node_modules/vite/package.json": `{"scripts": {"dev": "vite"}}`,
				".cache/app/package.json":            `{"scripts": {"dev": "vite"}}`,
				"vendor/tool/package.json":           `{"scripts": {"build": "tsc"}}`,
				"dist/package.json":                  `{"scripts": {"start": "node ."}}`,
				"build/package.json":                 `{"scripts": {"start": "node ."}}`,
				"target/package.json":                `{"scripts": {"start": "node ."}}`,
			},
			`{"servers": [{"name": "start", "command": ["npm", "run", "start"]}]}`,
		),
		Entry("parts whose folders share a name, each named by its whole path so no two programs share one",
			map[string]string{
				"apps/api/package.json":     `{"scripts": {"dev": "vite"}}`,
				"services/api/package.json": `{"scripts": {"dev": "node ."}}`,
				"web/package.json":          `{"scripts": {"dev": "vite"}}`,
			},
			`{"servers": [
				{"name": "apps/api dev", "command": ["npm", "run", "dev"], "cwd": "apps/api"},
				{"name": "services/api dev", "command": ["npm", "run", "dev"], "cwd": "services/api"},
				{"name": "web dev", "command": ["npm", "run", "dev"], "cwd": "web"}
			]}`,
		),
		Entry("a Procfile: a server for each process it declares, run by a shell, and nothing for its other lines",
			map[string]string{
				"Procfile": "# how we run\n\nweb: bundle exec rails server -p 3000\n  not a process\nworker_1:   bundle exec sidekiq\nempty:\n: nameless\n",
			},
			`{"servers": [
				{"name": "web", "command": ["sh", "-c", "bundle exec rails server -p 3000"]},
				{"name": "worker_1", "command": ["sh", "-c", "bundle exec sidekiq"]}
			]}`,
		),
		Entry("a Procfile for developing beside the one for deploying: only the processes of the first",
			map[string]string{
				"Procfile":     "web: bundle exec puma -C config/puma.rb\n",
				"Procfile.dev": "web: bin/rails server\ncss: bin/rails tailwindcss:watch\n",
			},
			`{"servers": [
				{"name": "web", "command": ["sh", "-c", "bin/rails server"]},
				{"name": "css", "command": ["sh", "-c", "bin/rails tailwindcss:watch"]}
			]}`,
		),
		Entry("a compose file: one server that brings its services up in the background, is stopped by bringing them down, and whose logs are the services'",
			map[string]string{"infra/docker-compose.yml": "services:\n  db:\n    image: postgres\n"},
			`{"servers": [{
				"name": "infra compose",
				"command": ["docker", "compose", "up", "--detach"],
				"stop": ["docker", "compose", "down"],
				"logs": ["docker", "compose", "logs", "--follow", "--tail", "100"],
				"cwd": "infra"
			}]}`,
		),
		Entry("two tools in one folder that give a program the same name: only the first",
			map[string]string{
				"web/Procfile":     "dev: bin/dev\nbuild: bin/watch-css\n",
				"web/package.json": `{"scripts": {"dev": "vite", "build": "vite build"}}`,
			},
			`{"servers": [
				{"name": "web dev", "command": ["sh", "-c", "bin/dev"], "cwd": "web"},
				{"name": "web build", "command": ["sh", "-c", "bin/watch-css"], "cwd": "web"}
			]}`,
		),
		Entry("a package that only starts",
			map[string]string{"package.json": `{"scripts": {"start": "next start"}}`},
			`{"servers": [{"name": "start", "command": ["npm", "run", "start"]}]}`,
		),
	)

	Describe("written as YAML", func() {
		It("writes the programs as YAML, each command on one line", func() {
			writeFile("package.json", `{"scripts": {"dev": "vite", "build": "vite build"}}`)

			Expect(runInit()).To(Succeed())

			Expect(readFile(".shannon/programs.yaml")).To(Equal(`servers:
  - name: dev
    command: [npm, run, dev]
jobs:
  - name: build
    command: [npm, run, build]
`))
		})

		It("writes the runners as YAML, each command on one line", func() {
			writeFile("go.mod", "module example.test/app\n")
			writeFile("Makefile", "test:\n\tgo test ./...\n")

			Expect(runInit()).To(Succeed())

			Expect(readFile(".shannon/test-runners.yaml")).To(Equal(
				"runners:\n  - name: go test\n    command: [go, test, ./...]\n  - name: make test\n    command: [make, test]\n",
			))
		})

		It("leaves runners already written as YAML, and says so", func() {
			writeFile("go.mod", "module example.test/app\n")
			writeFile(".shannon/test-runners.yaml", "runners: []\n")

			Expect(runInit()).To(Succeed())

			Expect(readFile(".shannon/test-runners.yaml")).To(Equal("runners: []\n"))
			Expect(stdout.String()).To(ContainSubstring("Kept .shannon/test-runners.yaml, which was already there\n"))
		})
	})
})
