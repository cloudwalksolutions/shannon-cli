---
name: shannon-specs
description: List what a program is required to do, read from its test suites with `shannon specs`, without running or opening them. Use when asked what a project, service, package or layer (unit, integration, e2e...) must do, what is already covered before adding a test, where a behaviour is specified, or which requirements are pending or skipped. Also use to review a test suite: whether it reads as requirements, whether each test does what its name says, and whether a suite is too long or mixes subjects.
---

# shannon specs

`shannon specs` prints the names of a project's test suites and specs as a nested list. Each line is one requirement, in the words its author gave it. It reads the files only: nothing is installed, built or run, so it works on any clone and takes about a second.

It reads Ginkgo, plain Go tests (with `t.Run` and table-driven cases), Gherkin feature files (Cucumber, godog, behave, pytest-bdd), Jest, Vitest, Cypress, Mocha and pytest.

## Why use it

The tests are the only record of what a program must do that fails when it stops being true. This list is that record with the code taken away, so it can be read and judged the way a requirements document is.

- **Check the behaviour.** Read a service or a layer top to bottom and ask whether this is what the program should do. A rule nobody wrote down is missing from the list, and a rule nobody wants is in it. Do this before adding a test, and before saying a feature is done.
- **Check that the tests speak well.** A list that reads as plain sentences about what the program does is a healthy suite. See "Reviewing a suite" below for what an unhealthy one looks like.
- **Check that each test does what it says.** The list is what the tests claim. A name is only worth trusting once its body has been read against it.

## Reviewing a suite

Read the default view first, then open what looks wrong with `--verbose`, which gives the file and line of every spec.

- **Names that do not state a behaviour.** A suite named after a class, function or file (`Dock`, `resolveConfig`, `cart.test`) or a spec named after an input (`macOS`, `%s`) says where the code is, not what it must do. A suite with no subject (`at off`, `the settings`) cannot be understood out of its file.
- **A test that does not match its name.** Open the spec at its line and read the body against the name: it should set up what the name says, do what the name says, and assert what the name promises, and nothing else. A name that promises more than the body asserts is a requirement nobody enforces. A body that asserts more than the name says holds a hidden requirement that needs its own spec.
- **A suite that is too long.** Dozens of specs flat under one suite have stopped being read. Look for the groups inside it and whether each is its own subject.
- **Subjects combined that should not be.** A suite whose specs speak of two different things (a command and the file format it happens to read, say) is two suites, and often two objects in the code. The opposite also shows: one subject scattered over several suites or layers.
- **The wrong layer.** A spec listed under unit that needs a network, or the same behaviour stated at three layers, is worth a question.
- **Requirements not enforced.** `[pending]` and `[skipped]` are promises nobody keeps yet; `[focused]` silently turns the rest of the suite off.

Report what you find with the file and line, and say which of these it is. Do not rename or move tests unless asked.

## Commands

Run it from the project's root. A path narrows the list to a folder or one file; it is given from the root.

```
shannon specs
shannon specs services/billing
shannon specs --layer e2e
shannon specs services/billing --layer unit --verbose
shannon specs services/billing --json
shannon specs services/billing --exact
```

- No path: the whole project.
- `--layer <name>`: one layer only. The layers are unit, component, integration, acceptance and e2e unless the project names its own; an unknown name is refused with the list of real ones.
- `--verbose`: adds where each requirement lives. Use it when you need to open or change the test, not when you only need to know what is required.
- `--json`: the same list as JSON, always with everything `--verbose` shows. Use it when a program will read the answer.
- `--exact`: asks each framework's own runner for the names its specs have when they run, so specs made in a loop or once per row are listed one by one. It runs the project's test tooling (`go test` with Ginkgo's dry run, `vitest list`, `pytest --collect-only`): no spec body runs, but the project must be installed and build, and it is much slower. Use it only when the names as written are not enough.

## Reading the output

```
services/billing
  unit
    Charging a card
      when the card is expired
        declines the charge
        says why [pending]
```

- The first level is a service: a folder that holds a manifest such as `go.mod` or `package.json`. `.` is the project root.
- The second level is the layer. It comes from the suite's tags, then its path, then what its framework usually tests.
- Below that are suites and, at the leaves, specs. Suites of the same name in one layer are shown as one.
- `[pending]` and `[skipped]` mark a requirement that is written down but not enforced.
- `[each]` marks one line that stands for several requirements: a spec that runs once per row or parameter. `--exact` lists them one by one.
- Folders named `fixtures` or `testdata` are left out, like `node_modules` and `vendor`.

With `--verbose`:

```
services/billing
  unit
    internal/charge/charge_test.go (ginkgo)
      Charging a card
        when the card is expired
          declines the charge :22
          says why [pending] :31 #slow
```

- Each file is named, relative to its service, with the framework that reads it.
- `:22` is the line of the spec in that file.
- `#slow` or `@slow` is a tag, label or mark.
- `[focused]` marks a spec that makes the runner skip the others.

## Limits

- Without `--exact`, a name built while the tests run is shown as it is written in the source, for example `fmt.Sprintf("holds %d items", limit)`, and rows of `it.each` and specs made in a loop are not expanded.
- `--exact` covers Ginkgo, Vitest and pytest. Other frameworks, and any file a runner fails on, are listed as written, with the reason on stderr.
- A file that cannot be read or parsed is named on stderr and the rest is still listed. Mention it when it matters to the answer.
- The list says what the tests claim, not whether they pass. Run the project's tests for that.

## Settings

A project can teach it new file patterns, layers or frameworks in `.shannon/specs.yaml`, and a user in `~/.shannon/agent/specs.yaml`. An entry with the same name as a shipped one replaces it.
