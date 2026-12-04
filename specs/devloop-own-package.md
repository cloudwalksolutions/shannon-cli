# Move devloop into its own pi package

devloop (pipeline runs, PRs, test runners, lazygit) starts inside shannon-cli, embedded and
restored on every start like the edit guard. Once it is stable it moves to its own repository as
a pi package, so any pi user can install it and shannon-cli stops carrying a Node toolchain.

## When

All of these are true:

- The planned features have landed: runs, focus and resize, PRs, test runners, lazygit, watch,
  and the ccloud preset.
- Its config format has not changed incompatibly for four weeks.
- No open bug against it.

## Steps

1. Create `cloudwalksolutions/pi-devloop` with the contents of `cmd/agent/extensions/devloop/`,
   `test/devloop/`, `test/fixtures/`, `package.json` and `tsconfig.json`, keeping their history
   (`git filter-repo --path ...`).
2. Give it a `package.json` `pi.extensions` entry, its own CI (typecheck, vitest) and npm release.
3. In shannon-cli, add `npm:@cloudwalksolutions/pi-devloop` to the packages shannon installs, and
   delete the embedded copy, the Node files and the `extensions` CI job in the same PR.
4. Keep reading `~/.shannon/agent/devloop.json` and `.pi/devloop.json` unchanged, so nobody's
   config moves.
