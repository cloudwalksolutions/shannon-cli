package cmd

import (
	"regexp"
	"slices"
)

type runner = program

type check struct {
	name    string
	command []string
}

func (p project) runners() []runner {
	var found []runner
	for _, folder := range p.listFoldersToLookIn() {
		found = append(found, runnablePart{project(p.path(folder)), folder}.listRunners()...)
	}
	nameByPathWhereNamesClash(found)
	return found
}

func (r runnablePart) listRunners() []runner {
	var found []runner
	names := map[string]bool{}
	for _, each := range slices.Concat(r.checksOfItsScripts(), r.checksItsFilesMark(), r.checksItsFilesDeclare()) {
		if !names[each.name] {
			found = append(found, r.buildProgram(each.name, each.command...))
		}
		names[each.name] = true
	}
	return found
}

var scriptsThatCheck = regexp.MustCompile(`^(test(:.+)?|lint|typecheck)$`)

func (r runnablePart) checksOfItsScripts() []check {
	node := nodePackage{r.project}
	var found []check
	for _, script := range node.scripts() {
		if scriptsThatCheck.MatchString(script) {
			found = append(found, check{script, []string{node.manager(), "run", script}})
		}
	}
	return found
}

var markedByAFile = []struct {
	files []string
	check check
}{
	{[]string{"go.mod"}, check{"go test", []string{"go", "test", "./..."}}},
	{[]string{"Cargo.toml"}, check{"cargo test", []string{"cargo", "test"}}},
	{[]string{"pytest.ini", "conftest.py"}, check{"pytest", []string{"pytest"}}},
	{[]string{"deno.json", "deno.jsonc"}, check{"deno test", []string{"deno", "test"}}},
	{[]string{"pom.xml"}, check{"mvn test", []string{"mvn", "test"}}},
	{[]string{"gradlew"}, check{"gradle test", []string{"./gradlew", "test"}}},
	{[]string{"*.sln", "*.csproj"}, check{"dotnet test", []string{"dotnet", "test"}}},
	{[]string{".rspec"}, check{"rspec", []string{"bundle", "exec", "rspec"}}},
	{[]string{"phpunit.xml", "phpunit.xml.dist"}, check{"phpunit", []string{"vendor/bin/phpunit"}}},
	{[]string{"mix.exs"}, check{"mix test", []string{"mix", "test"}}},
	{[]string{"Package.swift"}, check{"swift test", []string{"swift", "test"}}},
}

func (r runnablePart) checksItsFilesMark() []check {
	var found []check
	for _, marked := range markedByAFile {
		if slices.ContainsFunc(marked.files, r.has) {
			found = append(found, marked.check)
		}
	}
	return found
}

var declaredInAFile = []struct {
	file   string
	saying *regexp.Regexp
	check  check
}{
	{"pyproject.toml", regexp.MustCompile(`(?m)^\[tool\.pytest`), check{"pytest", []string{"pytest"}}},
	{"Makefile", regexp.MustCompile(`(?m)^test:`), check{"make test", []string{"make", "test"}}},
}

func (r runnablePart) checksItsFilesDeclare() []check {
	var found []check
	for _, declared := range declaredInAFile {
		if declared.saying.MatchString(r.readWhatItCan(declared.file)) {
			found = append(found, declared.check)
		}
	}
	return found
}
