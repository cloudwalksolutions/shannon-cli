---
description: Find what makes the code harder to change, show what each fix gains, and do the ones I pick
argument-hint: "[area]"
---
Look for clean-ups in: $@ (the whole repository when nothing is named).

1. Survey by area with `claude-code` subagents through `subagent`. Ask each for findings with file paths and counts, and check every claim yourself before showing it.
2. Look for:
   - dead code: exports nothing uses, branches nothing reaches, files nothing imports;
   - ugly comments: ones that explain how code works instead of the code saying it;
   - misplaced responsibility: a function whose name says one thing and whose body does another (`refuse` that only returns a sentence, `change` that also saves), a rule sitting in the code that wires events or draws the screen, a sentence shown to a person written inside the object that decides;
   - a function that mixes levels: one body that decides, unpacks an outside shape and joins text, a cast on data from outside past the edge, a value read by position, `&&` or a ternary deciding whether something happens;
   - loose abstractions: pass-through wrappers, an object that hands out its insides, a layer that adds nothing;
   - stale docs: a README, rules file or comment that says what the code no longer does;
   - files that are too long, and packages that hold unrelated things;
   - then the list under "After green" in the rules.
3. Show each finding with what fixing it gains, counted from the code: lines or files removed, copies or call sites before and after, and which tests already lock its behaviour.
4. Ask me which to take with `ask_user_question`.
5. Do the chosen ones the `/refactor` way.
