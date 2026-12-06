---
description: Fill in this project's AGENTS.md from the code
---
Fill in this project's `AGENTS.md` with facts about the project. $@

1. Read `AGENTS.md` as it is now. Keep everything already written in it, including anything moved in from `CLAUDE.md`.
2. Survey the project: its manifest and lockfiles, its entry points, its folders, its README, its CI configuration and its tests. Use subagents for wide searches and keep only conclusions.
3. Under "What this is", say in two or three sentences what the project does and who uses it.
4. Under "Commands", keep the commands already listed and add the ones a developer needs that are missing: install, run locally, build, lint, format, and each kind of test, each as the exact command.
5. Under "Where things live", list the folders and files that matter, one line each, saying what belongs there.
6. Add a section only for a fact a newcomer would get wrong without it, such as a required environment, a generated folder that must not be edited, or a service that has to be running.

Write facts only, each checked against the code, never guesses and never working rules: how to work is already loaded for every session. Change no file other than `AGENTS.md`. Finish by saying what you added.
