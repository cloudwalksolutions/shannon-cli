import { describe, expect, it } from "vitest";
import { Pipeline } from "../../cmd/agent/extensions/devloop/pipeline.ts";
import type { Provider } from "../../cmd/agent/extensions/devloop/runs.ts";
import { run, spyExecAnswering } from "./doubles.ts";

const provider: Provider = {
  list: ["ci", "runs", "{branch}"],
  logs: ["ci", "logs", "{id}"],
  fields: { id: "id", name: "name", status: ["status"] },
  status: { ok: "pass" },
};

describe("Pipeline", () => {
  it("lists the runs on the branch it is asked for, or on the checked-out one when asked for none", async () => {
    const { exec, calls } = spyExecAnswering({
      git: { stdout: "feature\n" },
      ci: { stdout: JSON.stringify([{ id: "1", name: "build", status: "ok" }]) },
    });
    const pipeline = new Pipeline(provider, () => exec);

    const named = await pipeline.runsOn("main");
    const checkedOut = await pipeline.runsOn(undefined);

    expect({ named, checkedOut, asked: calls.filter(([command]) => command === "ci") }).toEqual({
      named: { branch: "main", items: [{ id: "1", name: "build", url: "", status: "pass" }] },
      checkedOut: { branch: "feature", items: [{ id: "1", name: "build", url: "", status: "pass" }] },
      asked: [
        ["ci", "runs", "main"],
        ["ci", "runs", "feature"],
      ],
    });
  });

  it("lists the runs of the branch it is asked for without asking git", async () => {
    const { exec, calls } = spyExecAnswering({ ci: { stdout: "[]" } });

    expect({
      view: await new Pipeline(provider, () => exec).runsOn("perf/cache"),
      commands: calls.map(([command]) => command),
    }).toEqual({ view: { branch: "perf/cache", items: [] }, commands: ["ci"] });
  });

  it("says why instead of listing when nothing is checked out, and keeps the branch beside the provider's error", async () => {
    const runsWith = (replies: Parameters<typeof spyExecAnswering>[0]) =>
      new Pipeline(provider, () => spyExecAnswering(replies).exec).runsOn(undefined);

    expect([
      await runsWith({ git: { stderr: "fatal: not a git repository\n", code: 128 } }),
      await runsWith({ git: { stdout: "feat/login\n" }, ci: { stderr: "ci: please log in\n", code: 4 } }),
    ]).toEqual([
      { branch: "", error: "Not a git repository" },
      { branch: "feat/login", error: "ci: please log in" },
    ]);
  });

  it("gives a run's logs, or why they could not be read, and says when its provider has no logs", async () => {
    const working = spyExecAnswering({ ci: { stdout: "compiled\n" } });
    const broken = spyExecAnswering({ ci: { stderr: "no such run", code: 1 } });
    const { logs: _none, ...withoutLogs } = provider;

    expect({
      logs: await new Pipeline(provider, () => working.exec).logsOf(run("7")),
      whyNot: await new Pipeline(provider, () => broken.exec).logsOf(run("7")).catch((error: Error) => error.message),
      has: [new Pipeline(provider, () => working.exec).hasLogs, new Pipeline(withoutLogs, () => working.exec).hasLogs],
    }).toEqual({ logs: "compiled\n", whyNot: "no such run", has: [true, false] });
  });
});
