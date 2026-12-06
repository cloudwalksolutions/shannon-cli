import { describe, expect, it } from "vitest";
import { Pipeline } from "../../cmd/agent/extensions/devloop/pipeline.ts";
import type { Provider } from "../../cmd/agent/extensions/devloop/runs.ts";
import { mockExec, run } from "./doubles.ts";

const provider: Provider = {
  list: ["ci", "runs", "{branch}"],
  logs: ["ci", "logs", "{id}"],
  fields: { id: "id", name: "name", status: ["status"] },
  status: { ok: "pass" },
};

describe("Pipeline", () => {
  it("lists the runs on the branch it is asked for, or on the checked-out one when asked for none", async () => {
    const { exec, calls } = mockExec({
      git: { stdout: "feature\n" },
      ci: { stdout: JSON.stringify([{ id: "1", name: "build", status: "ok" }]) },
    });
    const pipeline = new Pipeline(provider, () => exec);

    const named = await pipeline.runsOn("main");
    const checkedOut = await pipeline.runsOn(undefined);

    expect({ named, checkedOut, asked: calls.filter(([command]) => command === "ci") }).toEqual({
      named: { branch: "main", runs: [{ id: "1", name: "build", url: "", status: "pass" }] },
      checkedOut: { branch: "feature", runs: [{ id: "1", name: "build", url: "", status: "pass" }] },
      asked: [
        ["ci", "runs", "main"],
        ["ci", "runs", "feature"],
      ],
    });
  });

  it("gives a run's logs, or why they could not be read, and says when its provider has no logs", async () => {
    const working = mockExec({ ci: { stdout: "compiled\n" } });
    const broken = mockExec({ ci: { stderr: "no such run", code: 1 } });
    const { logs: _none, ...withoutLogs } = provider;

    expect({
      logs: await new Pipeline(provider, () => working.exec).logsOf(run("7")),
      whyNot: await new Pipeline(provider, () => broken.exec).logsOf(run("7")),
      has: [new Pipeline(provider, () => working.exec).hasLogs, new Pipeline(withoutLogs, () => working.exec).hasLogs],
    }).toEqual({ logs: "compiled\n", whyNot: "no such run", has: [true, false] });
  });
});
