---
description: Fill in this project's AGENTS.md with how to see the project, not a copy of it
---
Fill in this project's `AGENTS.md`. $@

`AGENTS.md` is read at the start of every session, so every line in it costs context on every turn, and every detail copied into it is followed even after the code has moved on. It is not a description of the project. It holds two things only.

**What the code cannot tell you.** Facts nobody could learn by reading or running the project: a service that must be running first, a folder that is generated or still live but not to be copied, an account or permission that is needed, what must change together, a decision whose reason is not in the code.

**Where to look.** For each thing an agent will need to find fast, the command to run or the path to open, with a few words on what is there. Point at the source; never copy what it says.

Do it like this:

1. Read `AGENTS.md` as it is. Keep what is there, including anything moved in from `CLAUDE.md`.
2. Ask me first. Those facts are in my head, not in the repository, so before reading the code ask what an agent keeps getting wrong here, what must be set up or running, what is off limits, and which decisions were made outside the code. Ask in one go, and go on with what I answer.
3. Then look at the project just enough to add pointers: its manifests, entry points, CI and tests. Try each command and open each path before writing it down.
4. Add a heading only when you have something to put under it. Write each line as one plain sentence: the fact or pointer, and why it matters when that is not obvious.
5. Propose to remove any line, old or new, that restates what the codebase answers: lists of commands, dependencies, folder trees, summaries of what files do. Show me those lines and remove them only after I agree.

Leave out working rules; how to work is already loaded for every session. Change no file other than `AGENTS.md`, and finish by saying what you added and what you proposed to remove.
