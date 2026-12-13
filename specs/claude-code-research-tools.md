# Let the Claude Code research agent read the project

The `claude-code` agent Shannon hands surveys and reviews to comes from pi-subagents. It runs
plain `claude` with no tools, so it reads only the text Shannon hands it and cannot open a file.
A survey of a codebase done that way is only as good as what the main model pasted in.

It should read the project itself (Read, Glob, Grep), under the same secret-file denials as
Shannon's other Claude Code runs, and still change nothing.

## When

Right after the Claude Code level setting (pull request 118) has landed.

## Why it was not part of that pull request

pi-subagents' `claude-code` adapter fixes the launch at `--permission-mode plan --tools ""`, and
an agent file can only add a model and an effort level to it. Pointing the agent at
`claude-guarded` alone would guard an agent that reads nothing.

## Ways to do it

1. Shannon runs the research itself, the way it already runs the failure diagnosis: a command in
   `cmd/agent/extensions/claude-code/defaults.json`, run through `claude-guarded` with Read, Glob
   and Grep, offered to the model as a tool of Shannon's own. Nothing outside this repository
   has to change.
2. pi-subagents lets an agent file name the tools its `claude-code` adapter starts with. Shannon
   then ships its own `claude-code.md` with those tools and `command: claude-guarded`. This keeps
   one way of handing off work, but waits on a release that is not ours.

## What has to hold when it is done

- A survey handed to Claude Code can name files and lines it was not given.
- A file Shannon's denials cover cannot be read through it.
- It cannot edit a file or run a command.
- `/claude-code off` still stops it.
