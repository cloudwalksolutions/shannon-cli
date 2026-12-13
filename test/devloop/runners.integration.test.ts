import { spawn } from "node:child_process";
import { basename, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Exec } from "../../cmd/agent/extensions/devloop/command.ts";
import { runDefinition } from "../../cmd/agent/extensions/devloop/runners.ts";
import { RunnersFile } from "../../cmd/agent/extensions/devloop/runners-file.ts";
import { SettingsFile } from "../../cmd/agent/extensions/devloop/settings-file.ts";

const repo = resolve(import.meta.dirname, "../..");

const exec: Exec = (command, args, { cwd = "." } = {}) =>
  new Promise((done, fail) => {
    const child = spawn(command, args, {
      cwd: resolve(repo, cwd),
      env: { ...process.env, CI: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", fail);
    child.on("close", (code) => done({ stdout, stderr, code: code ?? 1 }));
  });

const thisReposRunners = new RunnersFile(
  new SettingsFile(resolve(repo, ".shannon/test-runners.json")),
);
const fixtures = (thisReposRunners.load().definitions ?? []).filter((runner) =>
  runner.cwd?.startsWith("test/fixtures"),
);

describe("this repo's fixture runners", () => {
  it("lists a passing and a failing runner for each fixture suite", () => {
    expect(fixtures.map((runner) => runner.name)).toEqual([
      "jest pass",
      "jest fail",
      "cypress component pass",
      "cypress component fail",
      "cypress e2e pass",
      "cypress e2e fail",
    ]);
  });

  it.each(fixtures.map((runner) => [runner.name, runner] as const))(
    "%s runs its spec and ends the way its name says",
    async (name, runner) => {
      const spec = basename(runner.command.at(-1) ?? "");

      const result = await runDefinition(exec, runner);

      expect({
        status: result.status,
        ranSpec: result.output.includes(spec),
        timed: result.ms > 0,
      }).toEqual({
        status: name.endsWith("pass") ? "pass" : "fail",
        ranSpec: true,
        timed: true,
      });
    },
  );
});
