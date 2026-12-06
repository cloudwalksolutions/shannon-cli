package cmd

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
)

type runner struct {
	Name    string   `json:"name"`
	Command []string `json:"command"`
}

type project string

func (p project) name() string {
	return filepath.Base(string(p))
}

func (p project) runners() []runner {
	return slices.Concat(p.runnersOfItsToolchains(), p.runnersOfItsScripts(), p.runnersOfItsMakefile())
}

type signpost struct{ shows, file string }

var signposts = []signpost{
	{"How it is checked", runnersFile},
	{"What it is, for people", "README.md"},
	{"Its module and dependencies", "go.mod"},
	{"Its scripts and dependencies", "package.json"},
	{"Its crate and dependencies", "Cargo.toml"},
	{"Its package and tools", "pyproject.toml"},
	{"Its tasks", "Makefile"},
	{"What CI runs", ".github/workflows"},
}

func (p project) whereToLook() []signpost {
	var standing []signpost
	for _, signpost := range signposts {
		if p.has(signpost.file) {
			standing = append(standing, signpost)
		}
	}
	return standing
}

func (p project) has(file string) bool {
	_, err := os.Stat(p.path(file))
	return err == nil
}

func (p project) read(file string) string {
	contents, _ := os.ReadFile(p.path(file))
	return string(contents)
}

func (p project) write(file string, contents []byte) error {
	if err := os.MkdirAll(filepath.Dir(p.path(file)), 0o755); err != nil {
		return err
	}
	return os.WriteFile(p.path(file), contents, 0o644)
}

func (p project) path(file string) string {
	return filepath.Join(string(p), file)
}

var toolchains = []struct {
	files  []string
	runner runner
}{
	{[]string{"go.mod"}, runner{"go test", []string{"go", "test", "./..."}}},
	{[]string{"Cargo.toml"}, runner{"cargo test", []string{"cargo", "test"}}},
	{[]string{"pyproject.toml", "pytest.ini"}, runner{"pytest", []string{"pytest"}}},
}

func (p project) runnersOfItsToolchains() []runner {
	var found []runner
	for _, toolchain := range toolchains {
		if slices.ContainsFunc(toolchain.files, p.has) {
			found = append(found, toolchain.runner)
		}
	}
	return found
}

var checksTheProject = regexp.MustCompile(`^(test(:.+)?|lint|typecheck)$`)

func (p project) runnersOfItsScripts() []runner {
	var found []runner
	for _, script := range p.scripts() {
		if checksTheProject.MatchString(script) {
			found = append(found, runner{script, []string{p.packageManager(), "run", script}})
		}
	}
	return found
}

var testTarget = regexp.MustCompile(`(?m)^test:`)

func (p project) runnersOfItsMakefile() []runner {
	makefile, _ := os.ReadFile(p.path("Makefile"))
	if !testTarget.Match(makefile) {
		return nil
	}
	return []runner{{"make test", []string{"make", "test"}}}
}

var lockfiles = []struct{ name, manager string }{
	{"pnpm-lock.yaml", "pnpm"},
	{"yarn.lock", "yarn"},
	{"bun.lock", "bun"},
}

func (p project) packageManager() string {
	for _, lockfile := range lockfiles {
		if p.has(lockfile.name) {
			return lockfile.manager
		}
	}
	return "npm"
}

func (p project) scripts() []string {
	var manifest struct{ Scripts json.RawMessage }
	data, _ := os.ReadFile(p.path("package.json"))
	if json.Unmarshal(data, &manifest) != nil {
		return nil
	}
	return keysInOrder(manifest.Scripts)
}

func keysInOrder(object json.RawMessage) []string {
	entries := json.NewDecoder(bytes.NewReader(object))
	if opening, _ := entries.Token(); opening != json.Delim('{') {
		return nil
	}
	var keys []string
	for entries.More() {
		key, _ := entries.Token()
		var value json.RawMessage
		_ = entries.Decode(&value)
		keys = append(keys, key.(string))
	}
	return keys
}
