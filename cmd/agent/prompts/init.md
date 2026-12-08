---
description: Fill in this project's AGENTS.md with how to see the project, and list the programs it runs
---
Fill in this project's `AGENTS.md`, then list the programs the project runs. $@

## AGENTS.md

`AGENTS.md` is read at the start of every session, so every line in it costs context on every turn, and every detail copied into it is followed even after the code has moved on. It is not a description of the project. It holds two things only.

**What the code cannot tell you.** Facts nobody could learn by reading or running the project: a service that must be running first, a folder that is generated or still live but not to be copied, an account or permission that is needed, what must change together, a decision whose reason is not in the code.

**Where to look.** For each thing an agent will need to find fast, the command to run or the path to open, with a few words on what is there. Point at the source; never copy what it says.

Do it like this:

1. Read `AGENTS.md` as it is. Keep what is there, including anything moved in from `CLAUDE.md`.
2. Ask me first. Those facts are in my head, not in the repository, so before reading the code ask what an agent keeps getting wrong here, what must be set up or running, what is off limits, and which decisions were made outside the code. Ask in one go, and go on with what I answer.
3. Then look at the project just enough to add pointers: its manifests, entry points, CI and tests. Try each command and open each path before writing it down.
4. Add a heading only when you have something to put under it. Write each line as one plain sentence: the fact or pointer, and why it matters when that is not obvious.
5. Propose to remove any line, old or new, that restates what the codebase answers: lists of commands, dependencies, folder trees, summaries of what files do. Show me those lines and remove them only after I agree.

Leave out working rules; how to work is already loaded for every session.

## The project's programs

The programs panel starts, stops and shows the output of what is listed in `.shannon/programs.yaml` (or `programs.json`, when the project has that instead). `shannon init` has already listed what a tool names by its own convention: a Procfile's processes, a compose file, a package's `dev`, `start` and `build` scripts. Everything a team named itself is yours to find: the targets of a Makefile, justfile or Taskfile, other scripts, and the steps a README tells a developer to type.

```yaml
servers:
  - name: api
    command: [make, watch]
    cwd: src/api
    port: 8100
  - name: db
    command: [make, db-up]
    stop: [make, db-down]
jobs:
  - name: migrate
    command: [make, migrate]
```

1. Read the file as it is, and keep every entry in it.
2. Read what each candidate does, not only its name. A server keeps running until it is stopped. One that starts something in the background and returns is a server with a `stop` command, and with a `logs` command too when the project has one that keeps printing what it logs. A job runs to an end: a migration, a seed, an install, a build.
3. Leave out tests, linters and type checks, which belong to the tests panel. Leave out anything that deploys, publishes, or deletes data.
4. Give a server a `port` only where the project plainly says which one it listens on. Shannon starts it with that port in `PORT`, so say so when a server ignores `PORT`: copies of it would all land on one port. `cwd` is the folder to run in, from the project's folder, and is left out for the project's folder itself. Every name is used once.
5. Do not run a program to learn what it does.
6. Show me the servers and jobs you would add, and write them only after I agree. They appear in the panel from the next session.

Change no file other than `AGENTS.md` and the programs file, and finish by saying what you added and what you proposed to remove.
