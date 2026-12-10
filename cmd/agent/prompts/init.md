---
description: Fill in this project's AGENTS.md with what the app is for and how to iterate on it, and list the programs it runs and its test runners
---
Fill in this project's `AGENTS.md`, then list the programs the project runs, then its test runners. $@

Decide everything you can find out by reading. Do not ask me whether something belongs, which option is right, or what is off limits: read the project and choose. Ask only to remove a line someone else wrote, and say what you added and why when you finish.

## AGENTS.md

`AGENTS.md` is read at the start of every session, so every line costs context on every turn. Shannon already loads how to work (test first, small steps, pull requests) for every project, and the programs and test runners files below already say how to run and check this one: do not repeat any of that. This is a first setup: a short starting point that grows as the work shows what is missing.

It holds three things, each under its own heading only when there is something to put there:

**What the app is for.** Two or three sentences: what it does, for whom, and what matters most to them. Take it from the README, the product's own words in the code and the docs, not from the folder layout.

**How to iterate here.** What a developer of this project does differently from the defaults, as the project itself shows it: which suite to run while working and which only before a pull request, what has to be up first, how changes are checked by hand when CI cannot (a preview, a seed, a test account), conventions the code and recent history follow that a linter does not enforce. Read the README's development section, `CONTRIBUTING`, a pull request template, CI, and any existing `AGENTS.md` or `CLAUDE.md`. Write only what you found; leave out what you would have to guess. Then one line per test suite saying which behaviour it describes (the end-to-end suite: what a user does in the app; a package's unit suite: its rules), so the specs are read before the code.

**Skills to use.** The skills available in this project (under `.agents/skills/` or `.pi/skills/` here, and in my own skills folder) that fit work on it, each with one line on when to use it. Leave the heading out when there are none.

1. Read `AGENTS.md` as it is and keep what is there, including anything moved in from `CLAUDE.md`.
2. Write each line as one plain sentence. Point at a file or a command instead of copying what it says.
3. If a line someone else wrote restates what the code, Shannon's own rules or the programs and test runners files already answer, list it at the end and remove it only after I agree.

## The project's programs

The programs panel starts, stops and shows the output of what is listed in `.shannon/programs.yaml` (or `programs.json`, when the project has that instead). `shannon init` has already listed what a tool names by its own convention: a Procfile's processes, a compose file, a package's `dev`, `start` and `build` scripts. Everything a team named itself is yours to find: the targets of a Makefile, justfile or Taskfile, other scripts, and the steps a README tells a developer to type.

```yaml
servers:
  - name: api
    command: [go, run, ./cmd/api]
    port: 8100
  - name: web
    command: [yarn, dev]
    cwd: web
    port: 5173
  - name: db
    command: [docker, compose, up, --detach, db]
    stop: [docker, compose, down]
    logs: [docker, compose, logs, --follow, --tail, "100"]
jobs:
  - name: migrate
    command: [go, run, ./cmd/migrate]
```

1. Keep every entry already in the file.
2. Read what each candidate does, not only its name. A server keeps running until it is stopped. One that starts something in the background and returns is a server with a `stop` command, and with a `logs` command when the project has one that keeps printing what it logs. A job runs to an end: a migration, a seed, an install, a build.
3. Leave out tests, linters, type checks and builds that only check the code: they are test runners. Leave out anything that deploys, publishes, or deletes data.
4. Give a server the `port` it really listens on when started that way. Find where the port comes from: the code that opens it (a default beside where `PORT` or a flag is read), the dev tool's own config (a watcher, a bundler, a framework's dev server), a compose file's ports, the env example file's keys, the README. When they disagree, the one the code uses with this command wins over what a document says. In your summary, say for each server where its port came from. Shannon starts it with that port in `PORT`. `cwd` is the folder to run in, from the project's folder, left out for the project's folder itself. Every name is used once.
5. Do not run a program to learn what it does. Write the file.

## The project's test runners

The tests panel runs what is listed in `.shannon/test-runners.yaml` (or `test-runners.json`, when the project has that instead). `shannon init` has already listed what a file plainly says, in the project's own folder and up to two folders below. Anything deeper, anything under a name a team chose, and anything only CI knows how to run is yours to find.

```yaml
runners:
  - name: api
    command: [go, test, ./...]
    cwd: src/api
  - name: web
    command: [yarn, test]
    cwd: web
  - name: web build
    command: [yarn, build]
    cwd: web
```

1. Keep every entry already in the file.
2. A runner is any command that checks the code and fails when it is wrong: tests, linters, type checks, and a build that CI runs as a check. Find them in each folder that holds a package or service of its own and in the steps CI runs. Each gets the `cwd` it runs in, left out for the project's folder itself. Every name is used once.
3. Prefer the command the tool itself gives (`go test ./...`, `yarn test`) over a wrapper, unless CI runs the wrapper.
4. Leave out a suite that needs something deployed, a real account, or data that is not the developer's own, and say in your summary that you left it out.
5. Do not run a runner to learn what it does. Write the file.

Change no file other than `AGENTS.md`, the programs file and the test runners file.
