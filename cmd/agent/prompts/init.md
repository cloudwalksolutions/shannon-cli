---
description: Fill in this project's AGENTS.md with how to see the project, and list the programs it runs and its test runners
---
Fill in this project's `AGENTS.md`, then list the programs the project runs, then its test runners. $@

## AGENTS.md

`AGENTS.md` is read at the start of every session, so every line in it costs context on every turn, and every detail copied into it is followed even after the code has moved on. It is not a description of the project, and this is a first setup: a short starting point that grows as the work shows what is missing, not an attempt to foresee it. It holds three things only.

**Where to look.** For each thing an agent will need to find fast, the command to run or the path to open, with a few words on what is there. Point at the source; never copy what it says.

**Its neighbours.** The project, what it needs directly in order to run, and what depends directly on it. Nothing further out.

**What is off limits.** What an agent must never touch here.

Do it like this:

1. Read `AGENTS.md` as it is. Keep what is there, including anything moved in from `CLAUDE.md`.
2. Read the project before asking me anything: its manifests, entry points, CI and tests. Try each command and open each path before writing it down.
3. Find its neighbours yourself. What it needs: the services its compose file starts, the clients its code builds, the names of the settings it reads. What depends on it: the API, package or image it publishes, the repositories its CI triggers, the folders next to it that import or call it. Give each one line: what it is and where in this project the link is. Stop one step out. A service run by someone else (a payment provider, a cloud API) gets a line only when the project cannot be run or tested without something set up for it.
4. Then ask me, in one go, only what reading could not settle. Always ask what is off limits, offering what you found that looks like it (generated folders, production configuration, commands that deploy or delete). Ask about a neighbour only where what you found contradicts itself or something needed to run is missing, and offer what you found as the answers to pick from. Ask nothing else: not what agents get wrong, not what might go wrong later, not for anything you could have read.
5. Add a heading only when you have something to put under it. Write each line as one plain sentence: the fact or pointer, and why it matters when that is not obvious.
6. Propose to remove any line, old or new, that restates what the codebase answers: lists of commands, dependencies, folder trees, summaries of what files do. Show me those lines and remove them only after I agree.

Leave out working rules; how to work is already loaded for every session.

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

1. Read the file as it is, and keep every entry in it.
2. Read what each candidate does, not only its name. A server keeps running until it is stopped. One that starts something in the background and returns is a server with a `stop` command, and with a `logs` command too when the project has one that keeps printing what it logs. A job runs to an end: a migration, a seed, an install, a build.
3. Leave out tests, linters and type checks: they are the test runners below. Leave out anything that deploys, publishes, or deletes data.
4. Give a server a `port` only where the project plainly says which one it listens on. Shannon starts it with that port in `PORT`, so say so when a server ignores `PORT`: copies of it would all land on one port. `cwd` is the folder to run in, from the project's folder, and is left out for the project's folder itself. Every name is used once.
5. Do not run a program to learn what it does.
6. Show me the servers and jobs you would add, and write them only after I agree. They appear in the panel from the next session.

## The project's test runners

The tests panel runs what is listed in `.shannon/test-runners.yaml` (or `test-runners.json`, when the project has that instead). `shannon init` has already listed what the project's own folder plainly says: a manifest's test command, a package's `test`, `lint` and `typecheck` scripts. It looks no further down, so in a project that keeps its code in folders below, the file may be missing or nearly empty, and the rest is yours to find.

```yaml
runners:
  - name: api
    command: [go, test, ./...]
    cwd: src/api
  - name: web
    command: [yarn, test]
    cwd: web
  - name: web lint
    command: [yarn, lint]
    cwd: web
```

1. Read the file as it is, and keep every entry in it.
2. Look in each folder that holds a package or service of its own, and at the steps CI runs, for the commands that check the code: its tests, its linter, its type check. Each one is a runner with the `cwd` it runs in, from the project's folder; leave `cwd` out for the project's folder itself. Every name is used once.
3. Prefer the command the tool itself gives (`go test ./...`, `yarn test`, `pytest`) over a wrapper, unless CI runs the wrapper.
4. Leave out a suite that needs something deployed, a real account, or data that is not the developer's own, and say that you left it out.
5. Do not run a runner to learn what it does.
6. Show me the runners you would add, and write them only after I agree. They appear in the panel from the next session.

Change no file other than `AGENTS.md`, the programs file and the test runners file, and finish by saying what you added and what you proposed to remove.
