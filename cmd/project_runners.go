package cmd

import (
	"regexp"
	"slices"
)

type runner struct {
	Name    string   `yaml:"name"`
	Command []string `yaml:"command,flow"`
}

func (p project) runners() []runner {
	var found []runner
	names := map[string]bool{}
	for _, each := range slices.Concat(p.runnersOfItsScripts(), p.runnersItsFilesMark(), p.runnersItsFilesDeclare()) {
		if !names[each.Name] {
			found = append(found, each)
		}
		names[each.Name] = true
	}
	return found
}

var scriptsThatCheck = regexp.MustCompile(`^(test(:.+)?|lint|typecheck)$`)

func (p project) runnersOfItsScripts() []runner {
	node := nodePackage{p}
	var found []runner
	for _, script := range node.scripts() {
		if scriptsThatCheck.MatchString(script) {
			found = append(found, runner{script, []string{node.manager(), "run", script}})
		}
	}
	return found
}

var markedByAFile = []struct {
	files  []string
	runner runner
}{
	{[]string{"go.mod"}, runner{"go test", []string{"go", "test", "./..."}}},
	{[]string{"Cargo.toml"}, runner{"cargo test", []string{"cargo", "test"}}},
	{[]string{"pytest.ini", "conftest.py"}, runner{"pytest", []string{"pytest"}}},
	{[]string{"deno.json", "deno.jsonc"}, runner{"deno test", []string{"deno", "test"}}},
	{[]string{"pom.xml"}, runner{"mvn test", []string{"mvn", "test"}}},
	{[]string{"gradlew"}, runner{"gradle test", []string{"./gradlew", "test"}}},
	{[]string{"*.sln", "*.csproj"}, runner{"dotnet test", []string{"dotnet", "test"}}},
	{[]string{".rspec"}, runner{"rspec", []string{"bundle", "exec", "rspec"}}},
	{[]string{"phpunit.xml", "phpunit.xml.dist"}, runner{"phpunit", []string{"vendor/bin/phpunit"}}},
	{[]string{"mix.exs"}, runner{"mix test", []string{"mix", "test"}}},
	{[]string{"Package.swift"}, runner{"swift test", []string{"swift", "test"}}},
}

func (p project) runnersItsFilesMark() []runner {
	var found []runner
	for _, marked := range markedByAFile {
		if slices.ContainsFunc(marked.files, p.has) {
			found = append(found, marked.runner)
		}
	}
	return found
}

var declaredInAFile = []struct {
	file   string
	saying *regexp.Regexp
	runner runner
}{
	{"pyproject.toml", regexp.MustCompile(`(?m)^\[tool\.pytest`), runner{"pytest", []string{"pytest"}}},
	{"Makefile", regexp.MustCompile(`(?m)^test:`), runner{"make test", []string{"make", "test"}}},
}

func (p project) runnersItsFilesDeclare() []runner {
	var found []runner
	for _, declared := range declaredInAFile {
		if declared.saying.MatchString(p.readWhatItCan(declared.file)) {
			found = append(found, declared.runner)
		}
	}
	return found
}
