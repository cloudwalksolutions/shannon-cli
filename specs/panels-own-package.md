# Move the panels extension into its own pi package

The panels extension (runs, PRs, test runners, lazygit) starts inside shannon-cli, embedded and
restored on every start like the edit guard. Once it is stable it moves to its own repository as
a pi package, so any pi user can install it and shannon-cli stops carrying a Node toolchain.

## When

All of these are true:

- The planned panels have landed: runs, focus and resize, PRs, test runners, lazygit, watch, and
  the ccloud preset.
- Its config format has not changed incompatibly for four weeks.
- No open bug against it.

## Steps

1. Create `cloudwalksolutions/pi-panels` with the contents of `cmd/agent/extensions/panels/`,
   `test/panels/`, `test/fixtures/`, `package.json` and `tsconfig.json`, keeping their history
   (`git filter-repo --path ...`).
2. Give it a `package.json` `pi.extensions` entry, its own CI (typecheck, vitest) and npm release.
3. In shannon-cli, add `npm:@cloudwalksolutions/pi-panels` to the packages shannon installs, and
   delete the embedded copy, the Node files and the `extensions` CI job in the same PR.
4. Keep reading `~/.shannon/agent/panels.json` and `.pi/panels.json` unchanged, so nobody's
   config moves.
