---
description: Land the current work through a pull request and watch its checks
argument-hint: "[title]"
---
Land the current work as a pull request${1:+ titled "$1"}.

1. Read the whole diff once for leftovers: stale names, dead exports, setup repeated across specs, test doubles named for what they are not, comments that explain code. Fix them now, in this PR.
2. Confirm the full test suite and lint are green locally; stop and report if not.
3. Create a branch off the default branch if we are still on it. Commit in logical chunks with conventional-commit messages.
4. Push and open the PR. Write its description for a reviewer who did not watch the work: plain language, short, no names you made up. It holds, in this order:
   - why the change exists: the problem or need, in a sentence or two, before anything about how;
   - what the increment does, in a few lines;
   - a manual QA plan: what to open, run or click to see it working, as exact commands or steps;
   - a link to the live environment it deployed to, if any;
   - anything needed beyond merging (a migration, a config or env change, a restart, a seed), as explicit steps with exact commands.
   It never holds a test plan: the tests run in CI.
   File any leftovers in the project's tracker and link them.
5. Watch the PR checks until every one finishes. On a red check, read its log, fix the cause with the same TDD rules, commit, push, and watch again.
6. Report the PR URL and the final state of each check. Do not merge unless I say so; once it merges, delete the local branch.
