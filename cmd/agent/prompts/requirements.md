---
description: Say what the program does, from its tests alone
argument-hint: "[area]"
---
What does the program do: $@ (all of it when nothing is named).

Answer from the test suites alone: spec names, their assertions and what they set up. For large suites, hand the reading to `claude-code` subagents through `subagent`, asking each for behaviours with the spec file and name that shows each one.

1. List the behaviours the tests prove, grouped the way a user would look for them.
2. A question the tests cannot answer is tech debt. Before looking in the source, append each one to `specs/tech-debt.md`: the question, where you looked, and the spec that would answer it.
3. Only then read the source for what is left, and say which answers came from the code rather than the tests.
