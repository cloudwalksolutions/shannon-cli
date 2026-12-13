---
description: Change structure without changing behaviour, and prove it
argument-hint: "<what to restructure>"
---
Refactor this: $@

A refactor changes structure only. The proof is the outer tests, the ones that drive the program the way its user does, passing unedited before and after. Without that proof it is not a refactor, just changing things.

1. Name the witness tests: the outer specs that cover this code. If none do, stop, say so, and offer to write them first: characterization specs that pin what it does today, in their own step.
2. Say what is wrong with the design (see "Clean code") and what it will look like after. Wait for my go.
3. Change one thing at a time, the witnesses green after each step:
   - a new object is added test-first while nothing uses it;
   - callers move to it one at a time;
   - what it replaced is deleted.
4. If a witness has to change for a step to pass, behaviour changed: stop and tell me.
5. Renames come last, in commits that only rename.
6. Before saying it is done, read every function you added or touched: its name against its body, and each rule and each sentence shown to a person against the layer it sits in. Moving code into objects does not make it clean; fix what is still misplaced, then hand back.

One pull request with small commits. Run every gate before opening it.
