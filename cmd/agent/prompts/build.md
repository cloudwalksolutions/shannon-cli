---
description: Build one behaviour outside-in, one failing spec at a time
argument-hint: "<behaviour>"
---
Build this behaviour: $@

The rules under "How work moves", "Clean code" and "Tests" apply; this is the loop.

1. Find the suite that covers this seam and extend it. Write the test list first: behaviours only, the edges from "How work moves" first, the happy path last. Show it to me.
2. Start outside: the first spec is the one nearest the user, through the real entry point.
3. Take one item. Write one spec, named in a few plain words. Run it and show the red; it must fail because the behaviour is missing.
4. Make the smallest change that passes it. Run the suite and show the green.
5. Clean up under green, design first. Say what you cleaned, or that nothing was worth it.
6. Repeat until the list is empty, then run every gate.

Never delete, skip or weaken a test to get green, and never copy what the code returned into what a test expects. A step that turns more than its one spec red is too big: fix forward to green, then take a smaller step.
