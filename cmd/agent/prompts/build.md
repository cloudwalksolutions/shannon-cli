---
description: Build one behavior, red → green → refactor
argument-hint: "<behavior>"
---
Build this behavior: $@

1. Find the test file and suite that already cover this seam; extend it rather than adding a low-value test.
2. Write ONE failing test for the smallest next slice of the behavior. Run only that package and show me the red output.
3. Write the minimal code that makes it pass, with the domain apart from presentation: the rule goes on the type it is about and answers with data; the code that prints or draws only shows that data. Run the package again and show the green output.
4. On green, look over what this slice touched, design before lines: a concept with no object of its own, state or a rule living in the wrong layer, an object depending on a bag of callbacks, a value whose rules are scattered among its users, a unit doing two jobs, one thing with two names. Then the smaller things: names that no longer fit, a spec in the wrong file, setup repeated across specs, a test double named for what it is not. Fix what is worth fixing now without editing the tests that describe the behaviour, run the package once more, and tell me what you cleaned up or that nothing was worth it.
5. Repeat from step 2 for the next slice until the behavior is complete, then run the full suite and lint.

One step is one change. Never write a second test before the first is green, and never make an edit you have not run the tests after. If the next step seems to need many edits at once, stop: that is coupling, so name it and loosen it first.

Stop and ask if the expected behavior is ambiguous.
