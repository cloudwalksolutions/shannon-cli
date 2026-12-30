import { describe, expect, it } from "vitest";
import { Pipeline } from "../../cmd/agent/extensions/devloop/pipeline.ts";
import type { Provider } from "../../cmd/agent/extensions/devloop/runs.ts";
import { run, spyExec, spyExecWithReplies } from "./doubles.ts";

const provider: Provider = {
  list: ["ci", "runs", "{branch}"],
  logs: ["ci", "logs", "{id}"],
  fields: { id: "id", name: "name", status: ["status"] },
  status: { ok: "pass" },
};

describe("the pipeline's runs for a branch", () => {
  it("lists the runs on the branch it is asked for, or on the checked-out one when asked for none", async () => {
    const { exec, calls } = spyExecWithReplies({
      git: { stdout: "feature\n" },
      ci: { stdout: JSON.stringify([{ id: "1", name: "build", status: "ok" }]) },
    });
    const pipeline = new Pipeline(provider, () => exec);

    const named = await pipeline.listRuns("main");
    const checkedOut = await pipeline.listRuns(undefined);

    expect({ named, checkedOut, asked: calls.filter(([command]) => command === "ci") }).toEqual({
      named: { branch: "main", items: [{ id: "1", name: "build", url: "", status: "pass" }] },
      checkedOut: {
        branch: "feature",
        items: [{ id: "1", name: "build", url: "", status: "pass" }],
      },
      asked: [
        ["ci", "runs", "main"],
        ["ci", "runs", "feature"],
      ],
    });
  });

  it("lists the runs on the default branch its provider names when asked for none, and on the checked-out one when that command fails", async () => {
    const naming = { ...provider, defaultBranch: ["ci", "default-branch"] };
    const runs = JSON.stringify([{ id: "1", name: "deploy", status: "ok" }]);
    const answering = (defaultBranch: { stdout: string; code: number }) =>
      spyExec(async (command, args) => {
        if (command === "git") return { stdout: "feature\n", stderr: "", code: 0 };
        return args[0] === "default-branch"
          ? { ...defaultBranch, stderr: "" }
          : { stdout: runs, stderr: "", code: 0 };
      }).exec;

    const named = await new Pipeline(naming, () =>
      answering({ stdout: "trunk\n", code: 0 }),
    ).listRuns(undefined);
    const failing = await new Pipeline(naming, () => answering({ stdout: "", code: 1 })).listRuns(
      undefined,
    );

    expect([named.branch, failing.branch]).toEqual(["trunk", "feature"]);
  });

  it("lists the runs of the branch it is asked for without asking git", async () => {
    const { exec, calls } = spyExecWithReplies({ ci: { stdout: "[]" } });

    expect({
      view: await new Pipeline(provider, () => exec).listRuns("perf/cache"),
      commands: calls.map(([command]) => command),
    }).toEqual({ view: { branch: "perf/cache", items: [] }, commands: ["ci"] });
  });

  it("says why instead of listing when nothing is checked out, and keeps the branch beside the provider's error", async () => {
    const runsWith = (replies: Parameters<typeof spyExecWithReplies>[0]) =>
      new Pipeline(provider, () => spyExecWithReplies(replies).exec).listRuns(undefined);

    expect([
      await runsWith({ git: { stderr: "fatal: not a git repository\n", code: 128 } }),
      await runsWith({
        git: { stdout: "feat/login\n" },
        ci: { stderr: "ci: please log in\n", code: 4 },
      }),
    ]).toEqual([
      { branch: "", error: "Not a git repository" },
      { branch: "feat/login", error: "ci: please log in" },
    ]);
  });

  it("gives a run's logs, or fails saying why they could not be read, or that its provider has no logs command", async () => {
    const working = spyExecWithReplies({ ci: { stdout: "compiled\n" } });
    const broken = spyExecWithReplies({ ci: { stderr: "no such run", code: 1 } });
    const { logs: _none, ...withoutLogs } = provider;
    const failure = (logs: Promise<string>) => logs.catch((error: Error) => error.message);

    expect({
      logs: await new Pipeline(provider, () => working.exec).readLogs(run("7")),
      broken: await failure(new Pipeline(provider, () => broken.exec).readLogs(run("7"))),
      none: await failure(new Pipeline(withoutLogs, () => working.exec).readLogs(run("7"))),
      ran: working.calls.length,
    }).toEqual({
      logs: "compiled\n",
      broken: "no such run",
      none: "This provider has no logs command",
      ran: 1,
    });
  });

  it("looks up nothing, running nothing, when its provider has no command to look up a run", async () => {
    const { exec, calls } = spyExecWithReplies({});

    expect({
      found: await new Pipeline(provider, () => exec).lookUp(run("7")),
      ran: calls,
    }).toEqual({
      found: undefined,
      ran: [],
    });
  });
});
