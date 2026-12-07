---
description: Build one behavior, red → green → refactor
argument-hint: "<behavior>"
---
Build this behavior: $@

The test comes first because it is the code's first user: write it the way a caller would want to use the code, and let that decide the interface.

1. Find the test file and suite that already cover this seam; extend it rather than adding a low-value test.
2. Before any test, show me the list of what can go wrong at each edge this behavior touches (see "How work moves" in the rules): its input, its files, the programs and servers it calls, two of it at once, the user interrupting, and outside text reaching the screen or a command. Mark any case you will leave without a test and say why. The slices are taken from this list, errors and edge cases first, the happy path last.
3. Write ONE failing test for the next slice on the list. Run only that package and show me the red output.
4. Write the minimal code that makes it pass, with the domain apart from presentation: the rule goes on the type it is about and answers with data; the code that prints or draws only shows that data. Run the package again and show the green output.
5. On green, look over what this slice touched, design before lines, using the list under "Clean code" in the rules. Then the smaller things: names that no longer fit, a spec in the wrong file, setup repeated across specs, a test double named for what it is not. Fix what is worth fixing now without editing the tests that describe the behaviour, run the package once more, and tell me what you cleaned up or that nothing was worth it.
6. Repeat from step 3 for the next slice until the list is done, then run the full suite and lint.

Step 5 is part of every cycle, not something to collect for a later pull request: clean-up that waits for its own pull request tends not to happen, or to be reviewed with less urgency.

One step is one change. Never write a second test before the first is green, and never make an edit you have not run the tests after. If the next step seems to need many edits at once, stop: that is rigidity, so name what is known in too many places and put it in one first.

Stop and ask if the expected behavior is ambiguous.
