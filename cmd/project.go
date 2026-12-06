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

func (p project) path(name ...string) string {
	return filepath.Join(append([]string{string(p)}, name...)...)
}

func (p project) has(name string) bool {
	_, err := os.Stat(p.path(name))
	return err == nil
}

func (p project) runners() []runner {
	return slices.Concat(p.runnersOfItsToolchains(), p.runnersOfItsScripts(), p.runnersOfItsMakefile())
}

func (p project) keepRunners(runners []runner) error {
	path := p.path(".pi", "test-runners.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	written, _ := json.MarshalIndent(map[string]any{"runners": runners}, "", "  ")
	return os.WriteFile(path, append(written, '\n'), 0o644)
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
		if entries.Decode(&value) != nil {
			return keys
		}
		keys = append(keys, key.(string))
	}
	return keys
}
