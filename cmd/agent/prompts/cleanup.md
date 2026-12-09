---
description: Find where the code can be cleaner, show what each clean-up gains, and do the ones I pick
argument-hint: "[area to look at]"
---
Look for clean-ups in: $@ (the whole repository when nothing is named).

1. Read the code itself, not only its names. Look for these, in this order:
   - configuration written into code: lists of names, file patterns, commands, languages or limits that belong in a settings file with shipped defaults, so the code holds only the general rule;
   - a concept with no object of its own: behaviour spread over free functions and call sites that belongs on a domain object with state;
   - an object that hands out its insides for callers to inspect, or a caller reaching through one object into another, where it should tell the object what to do;
   - a rule or wording decided in the wrong layer: presentation deciding a domain outcome, or domain code wording a message;
   - a unit with two reasons to change; a new case that means editing several places; a caller that depends on more than it uses;
   - one piece of knowledge kept in two places: copied logic, the same check at several call sites, one thing with two names;
   - a name that says something other than what the code does: a function named as a question or a noun, or one called for something its name does not cover;
   - shared mutable state: globals, or settings read from the environment past the program's ports.
2. For a large area, split it among read-only reviewers by area. Check every claim they make against the code yourself before showing it; drop what does not hold and say so.
3. Show each clean-up with its outcome, counted from the code, never guessed:
   - duplication: copies before and after;
   - coupling: call sites that reach into another object, or places to edit for one future change, before and after;
   - readability: what a reader no longer has to keep in mind;
   - the principle it restores: single responsibility, open/closed, interface segregation, dependency inversion, or law of Demeter;
   - whether behaviour changes (that part starts as a failing test) and which tests already lock the rest.
4. Ask me with a form which ones to take, and settle any behaviour change the same way.
5. Do the chosen ones the way `/refactor` says: one pull request of small steps, one caller at a time, tests green after every step.

Leave formatting, comments and test coverage out of the list.
