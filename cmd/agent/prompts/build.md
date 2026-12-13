---
description: Build one behaviour outside-in, constraining it with errors and edge cases before the happy path
argument-hint: "<behaviour>"
---
Build this behaviour: $@

Constrain the problem from the outside in. Each spec fences off what the code must not do, until the happy path is the one case left. Do not go for gold first: the general solution comes last, forced by the specs, never written up front.

The rules under "How work moves", "Clean code" and "Tests" apply; this is the loop.

1. Find the suite that covers this seam and extend it.
2. Write the test list before any code, behaviours only, ordered:
   - errors at each edge the behaviour touches (see "How work moves"): bad or missing input, a missing or unreadable file, a program that fails, hangs or prints junk, the user interrupting;
   - edge cases: empty, one, many, the boundary values, the same thing twice at once;
   - the happy path, last.
   Show me the list, and say which cases you will leave without a spec and why.
3. Start at the outermost layer, the one nearest the user, through the real entry point. Move inward only when a spec there needs a piece that doesn't exist yet.
4. Take the next item. Write one spec, named in a few plain words. Run it and show the red; it must fail because the behaviour is missing.
5. Make the simplest change that passes it, even if it is obviously not the final code (a constant, a single branch). Let the next spec force it to become general. Run the suite and show the green.
6. Clean up under green, design first. As the specs get more specific, the code gets more generic: if it now holds a special case per spec, generalise it before the next one. Say what you cleaned, or that nothing was worth it.
7. If the next spec would need a big rewrite, you are stuck: the code stayed too specific. Generalise it under the green specs first, or take a smaller spec, instead of forcing it through.
8. Repeat until the list is empty. Then read every function you added against its name and its layer (see "Clean code"), fix what is misplaced, and run every gate.

Never delete, skip or weaken a test to get green, and never copy what the code returned into what a test expects. A step that turns more than its one spec red is too big: fix forward to green, then take a smaller step.
