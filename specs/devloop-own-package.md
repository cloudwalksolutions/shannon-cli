# Move devloop into its own pi package

devloop (pipeline runs, PRs, test runners, lazygit) starts inside shannon-cli, embedded and
restored on every start like the edit guard. Once it is stable it moves to its own repository as
a pi package, so any pi user can install it and shannon-cli's Node toolchain shrinks to what its
other extensions need.

## When

All of these are true:

- The ccloud preset, the last planned feature, has landed.
- Its config format has not changed incompatibly for four weeks.
- No open bug against it.

## Steps

1. Create `cloudwalksolutions/pi-devloop`, keeping history (`git filter-repo --path ...`), with:
   - `cmd/agent/extensions/devloop/`, `test/devloop/` and `test/fixtures/`;
   - `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts` and `biome.json`;
   - `.pi/test-runners.json`, which the integration specs read;
   - the devloop spec in `e2e/agent_test.go`, rewritten against plain pi;
   - the Devloop section of the README.
2. Give it a `package.json` `pi.extensions` entry, its own CI (lint, typecheck, vitest) and npm
   release.
3. In shannon-cli, in one PR:
   - add `npm:@cloudwalksolutions/pi-devloop` to the packages shannon installs;
   - delete the embedded copy, its specs and fixtures, and the devloop entries in
     `cmd/root_test.go`;
   - keep the Node files and the `extensions` CI job for the sign-in and edit-guard extensions;
   - remove `~/.shannon/agent/extensions/devloop/` on start, because restoring never deletes and
     the old copy would load beside the package.
4. Keep reading `~/.shannon/agent/devloop.json` and `.pi/devloop.json` unchanged, so nobody's
   config moves.
