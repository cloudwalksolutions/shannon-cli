# `shannon --resume` resumes this project's latest session

`shannon --resume` passes `--resume` through to the agent, which opens a picker of sessions. The
developer wants it to go straight back into the most recent session started in the folder they run
it from.

## Goal

`shannon --resume` in a project opens the latest session of that project. With no session there, it
says so and starts a new one. A way to pick an older session stays available.

## To settle before planning

- What the agent's own `--resume` and `--continue` already do and how they choose a session (by
  folder or globally), found by reading the agent's docs and session files.
- Whether `shannon` maps `--resume` to the agent's `--continue`, or picks the session file itself,
  and which flag keeps the picker, decided with the user.

## Done when

An e2e spec starts two sessions in one project and one in another, then runs `shannon --resume` in
the first project and lands in its latest session.
