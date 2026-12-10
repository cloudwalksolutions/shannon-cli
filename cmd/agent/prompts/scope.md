---
description: Scope and shape a piece of work into stories with behaviours and points
argument-hint: "<idea>"
---
Scope this: $@

Shape it before anyone builds it. Change no code.

1. Ground it. Hand the survey to `claude-code` subagents through `subagent`: one reads the specs and code this touches; one reads the current official docs for each library, tool or API involved, at the version the project uses. Ask each for conclusions with file paths or URLs, and check yourself the ones the plan depends on.
2. Map examples. List the idea's rules, concrete examples under each rule, and the open questions. Many questions mean a spike or a question for me; many rules mean it splits.
3. Settle each question that is mine through `ask_user_question`, with a recommended answer.
4. Write the stories. Each is a slice the user can see, checked against INVEST (independent, negotiable, valuable, estimable, small, testable); say which letter a story fails and fix it. For each story:
   - why it matters, in a sentence;
   - its behaviours as given / when / then, edges first and the happy path last: the specs `/build` will write;
   - out of scope, rabbit holes (too unknown to bet on) and no-gos (left out on purpose);
   - points: 1, 2, 3, 5 or 8, sized against work this project already did. Anything bigger than 8 splits. An unknown that blocks the estimate becomes a time-boxed spike story, pointed instead.
5. Ask me where it goes: `specs/<name>.md` in this repository, or tickets on the project's board. Write it there and nowhere else.
