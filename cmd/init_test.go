package cmd_test

import (
	"bytes"
	"os"
	"path/filepath"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon init", func() {
	var (
		project string
		stdout  bytes.Buffer
	)

	initProject := func() error {
		return cmd.Run([]string{"init"}, cmd.Env{Home: GinkgoT().TempDir(), Project: project, Stdout: &stdout})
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
		project = GinkgoT().TempDir()
		stdout.Reset()
	})

	DescribeTable("gives the project a runner for each way of testing it that it finds",
		func(files map[string]string, runners string) {
			for name, contents := range files {
				has(name, contents)
			}

			Expect(initProject()).To(Succeed())

			Expect(read(".pi/test-runners.json")).To(MatchJSON(`{"runners": ` + runners + `}`))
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
		Entry("a Rust crate",
			map[string]string{"Cargo.toml": "[package]\n"},
			`[{"name": "cargo test", "command": ["cargo", "test"]}]`,
		),
		Entry("a Python project, once however many of its files say so",
			map[string]string{"pyproject.toml": "[project]\n", "pytest.ini": "[pytest]\n"},
			`[{"name": "pytest", "command": ["pytest"]}]`,
		),
		Entry("a Makefile with a test target, beside whatever else it finds",
			map[string]string{"go.mod": "module example.test/app\n", "Makefile": "build:\n\tgo build\n\ntest: build\n\tgo test ./...\n"},
			`[
				{"name": "go test", "command": ["go", "test", "./..."]},
				{"name": "make test", "command": ["make", "test"]}
			]`,
		),
	)

	It("writes no runners file when it finds no way to test the project, and says so", func() {
		has("Makefile", "testdata:\n\tmkdir testdata\n")

		Expect(initProject()).To(Succeed())

		Expect(filepath.Join(project, ".pi", "test-runners.json")).NotTo(BeAnExistingFile())
		Expect(stdout.String()).To(ContainSubstring("Found no test commands, so wrote no .pi/test-runners.json\n"))
	})
})
