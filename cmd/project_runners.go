package cmd

import (
	"regexp"
	"slices"
)

func (p project) findRunners() []program {
	var found []program
	for _, each := range p.listFolders() {
		found = append(found, each.findRunners()...)
	}
	prefixDuplicateNames(found)
	return found
}

func (f folder) findRunners() []program {
	listed := slices.Concat(f.listScriptRunners(), f.listMarkerFileRunners(), f.listDeclaredRunners())
	var found []program
	for _, each := range dropRepeatedNames(map[string]bool{}, listed) {
		found = append(found, f.prefixWithFolder(each))
	}
	return found
}

var runnerScriptName = regexp.MustCompile(`^(test(:.+)?|lint|typecheck)$`)

func (f folder) listScriptRunners() []program {
	node := nodePackage{f}
	var found []program
	for _, script := range node.listScripts() {
		if runnerScriptName.MatchString(script) {
			found = append(found, program{Name: script, Command: []string{node.detectManager(), "run", script}})
		}
	}
	return found
}

var runnersByMarkerFile = []struct {
	files  []string
	runner program
}{
	{[]string{"go.mod"}, program{Name: "go test", Command: []string{"go", "test", "./..."}}},
	{[]string{"Cargo.toml"}, program{Name: "cargo test", Command: []string{"cargo", "test"}}},
	{[]string{"pytest.ini", "conftest.py"}, program{Name: "pytest", Command: []string{"pytest"}}},
	{[]string{"deno.json", "deno.jsonc"}, program{Name: "deno test", Command: []string{"deno", "test"}}},
	{[]string{"pom.xml"}, program{Name: "mvn test", Command: []string{"mvn", "test"}}},
	{[]string{"gradlew"}, program{Name: "gradle test", Command: []string{"./gradlew", "test"}}},
	{[]string{"*.sln", "*.csproj"}, program{Name: "dotnet test", Command: []string{"dotnet", "test"}}},
	{[]string{".rspec"}, program{Name: "rspec", Command: []string{"bundle", "exec", "rspec"}}},
	{[]string{"phpunit.xml", "phpunit.xml.dist"}, program{Name: "phpunit", Command: []string{"vendor/bin/phpunit"}}},
	{[]string{"mix.exs"}, program{Name: "mix test", Command: []string{"mix", "test"}}},
	{[]string{"Package.swift"}, program{Name: "swift test", Command: []string{"swift", "test"}}},
}

func (f folder) listMarkerFileRunners() []program {
	var found []program
	for _, marked := range runnersByMarkerFile {
		if slices.ContainsFunc(marked.files, f.has) {
			found = append(found, marked.runner)
		}
	}
	return found
}

var runnersDeclaredInFile = []struct {
	file    string
	pattern *regexp.Regexp
	runner  program
}{
	{"pyproject.toml", regexp.MustCompile(`(?m)^\[tool\.pytest`), program{Name: "pytest", Command: []string{"pytest"}}},
	{"Makefile", regexp.MustCompile(`(?m)^test:`), program{Name: "make test", Command: []string{"make", "test"}}},
}

func (f folder) listDeclaredRunners() []program {
	var found []program
	for _, declared := range runnersDeclaredInFile {
		if declared.pattern.MatchString(f.readOrEmpty(declared.file)) {
			found = append(found, declared.runner)
		}
	}
	return found
}
