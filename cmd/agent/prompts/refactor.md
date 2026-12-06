---
description: Restructure code without changing what it does, and prove it
argument-hint: "<what to restructure>"
---
Refactor this, changing structure and never behaviour: $@

A refactor is only a refactor if tests prove behaviour did not change. Keep one side fixed at a time.

1. Say what is wrong with the design before touching anything, using the list under "Clean code" in the rules, and what the code should look like after. Wait for my go.
2. Tests first, code untouched: move the test files' builders and set-up into test support, so the test files can survive the change. Run the suite. Commit this on its own. A test that stays hard to read after that is pointing at the code: the object is hard to use, so it is a target of the refactor, not something for a helper to hide.
3. Then code, test files untouched. For each new object:
   - add it test-first, with its own tests, while nothing uses it; that test is its first caller, so build and call it there exactly as the code will;
   - switch its callers to it one at a time, running the tests after each;
   - delete what it replaced.
4. The tests that describe behaviour from outside are the witness and are not edited. A test that reached a rule through the wrong object moves with the rule; tell me which ones moved.
5. If an outside test has to change for a step to pass, behaviour changed: stop and tell me.
6. Renames come last, in commits that rename and do nothing else.

It is one pull request, with small steps and readable commits inside it. Run every gate before opening it.
