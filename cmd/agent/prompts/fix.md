---
description: Catch a bug with failing tests, then fix it
argument-hint: "<bug>"
---
Fix this: $@

1. Reproduce it: write the smallest spec, at the layer where the user meets the bug, that fails because of it. Run it and show the red. If it passes, the bug is somewhere else: keep looking before you change code.
2. Ask why the existing tests missed it, and what else crosses the same edge. Add a failing spec for each case that shares the cause.
3. Make the smallest change that turns them green. Run the suite and show it.
4. The specs stay as the regression. If the fix needs restructuring, do that first, the `/refactor` way and under green, then the fix.
