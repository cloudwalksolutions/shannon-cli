---
description: Fill in this project's AGENTS.md with how to see the project, not a copy of it
---
Fill in this project's `AGENTS.md`. $@

`AGENTS.md` is read at the start of every session, so every line in it costs context on every turn, and every detail copied into it goes stale the day the code changes. It is not a description of the project. It holds two things only.

**How to see the project.** The quickest way to look at each thing an agent will need: the command to run or the file to open that shows it, as it is right now. For example the command that lists the routes, the file that defines the schema, the folder the migrations live in, the script that prints the environment a service needs. Point at the source; never copy what it says.

**What the code cannot tell you.** Facts nobody could learn by reading or running the project: a service that must be running first, a folder that is generated and must not be edited, an account or permission that is needed, a decision whose reason is not in the code.

Do it like this:

1. Read `AGENTS.md` as it is. Keep what is there, including anything moved in from `CLAUDE.md`.
2. Survey the project: its manifests, entry points, folders, CI and tests. Use subagents for wide searches and keep only conclusions.
3. Under "Where to look", add one line per thing worth finding fast, each a command or a path. Try each command and open each path before writing it down.
4. Under "What the code cannot tell you", add only what you found evidence for. If something looks needed but you cannot confirm it, ask me instead of guessing.
5. Remove any line, old or new, that restates something the codebase answers: lists of commands, dependencies, folder trees, summaries of what files do.

Leave out working rules: how to work is already loaded for every session. Write for a person as much as for an agent: plain sentences, short lines, no jargon. Change no file other than `AGENTS.md`, and finish by saying what you added and what you removed.
