import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { TestRunner } from "../../cmd/agent/extensions/devloop/test-runner.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";

const jest = { name: "jest", command: ["npx", "jest"] };

const go = { name: "go", command: ["go", "test"] };

const lint = { name: "lint", command: ["npm", "run", "lint"] };

const passed: Result = { status: "pass", output: "", ms: 10 };

const failed: Result = { status: "fail", output: "expected 2 to be 3", ms: 200 };

const resultIn = (ms: number, result: Result) =>
  new Promise<Result>((resolve) => setTimeout(() => resolve(result), ms));

function testRunners(run: (runner: Runner, signal: AbortSignal) => Promise<Result>, definitions = [jest, go]) {
  const told: string[] = [];
  const changes = { count: 0 };
  const reports = new FailureReports(true, { send: (failure) => told.push(failure), remember: () => {} });
  const kept: Runner[][] = [];
  const file = {
    holds: definitions as Runner[] | undefined,
    problems: [] as string[],
    load: () => ({ definitions: file.holds, problems: file.problems }),
    save: (list: Runner[]) => {
      if (file.problems.length > 0) return "test-runners.json could not be read; fix it first";
      kept.push(list);
      file.holds = list;
      return undefined;
    },
  };
  const runners = new TestRunners(definitions, {
    run,
    reports,
    redraw: () => changes.count++,
    file,
  });
  const the = (name: string) => runners.all?.find((runner) => runner.name === name) as TestRunner;
  const listed = () => runners.all?.map((runner) => runner.toDefinition());
  return { runners, the, listed, told, changes, kept, file };
}

describe("TestRunners", () => {
  beforeEach(() => vi.useFakeTimers({ now: 5000 }));
  afterEach(() => vi.useRealTimers());

  it("take in what was written to the file since when they are reloaded, one that is running staying listed, and redraw", () => {
    const { runners, the, listed, file, changes } = testRunners(() => resultIn(1000, passed));
    void runners.run(the("go"));
    file.holds = [lint];
    const before = changes.count;

    runners.reload();

    expect({ listed: listed(), redrawn: changes.count > before }).toEqual({ listed: [lint, go], redrawn: true });
  });

  it("has a runner running until its result is in, and says it changed when it starts and when that is in", async () => {
    const { runners, the, changes } = testRunners(() => resultIn(1000, passed));
    const seen = () => ({ status: the("jest").status, any: runners.isAnyRunning(), changes: changes.count });

    void runners.run(the("jest"));
    const whileRunning = seen();
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, seen()]).toEqual([
      { status: "running", any: true, changes: 1 },
      { status: "pass", any: false, changes: 2 },
    ]);
  });

  it("reports a failed run to the agent, once for a runner started twice", async () => {
    const { runners, the, told } = testRunners(() => resultIn(100, failed));

    void runners.run(the("jest"));
    void runners.run(the("jest"));
    await vi.advanceTimersByTimeAsync(100);

    expect(told).toEqual([the("jest").failureReport()]);
  });

  it("stops a runner, reporting nothing of the stopped run", async () => {
    const { runners, the, told } = testRunners(() => resultIn(1000, failed));
    void runners.run(the("jest"));

    the("jest").stop();
    await vi.advanceTimersByTimeAsync(1000);

    expect({ status: the("jest").status, told }).toEqual({ status: "stopped", told: [] });
  });

  it("runs all its runners one after another, the rest queued meanwhile, skipping one stopped while it waited", async () => {
    const starts: string[] = [];
    const slow = (runner: Runner) => {
      starts.push(runner.name);
      return resultIn(100, passed);
    };
    const { runners, the } = testRunners(slow, [jest, go, lint]);

    void runners.runAll();
    const queued = ["jest", "go", "lint"].map((name) => the(name).isQueued);
    the("go").stop();
    await vi.advanceTimersByTimeAsync(100);
    const afterTheFirst = [...starts];
    await vi.advanceTimersByTimeAsync(100);

    expect({ queued, afterTheFirst, starts, goRan: the("go").lastMs() !== undefined }).toEqual({
      queued: [false, true, true],
      afterTheFirst: ["jest", "lint"],
      starts: ["jest", "lint"],
      goRan: false,
    });
  });

  it("runs all but a runner whose stopped command is still ending, which it neither starts nor waits for", async () => {
    const starts: string[] = [];
    const jestNeverEnds = (runner: Runner) => {
      starts.push(runner.name);
      return runner.name === "jest" ? new Promise<Result>(() => {}) : resultIn(100, passed);
    };
    const { runners, the } = testRunners(jestNeverEnds);
    void runners.run(the("jest"));
    the("jest").stop();

    const ranAll = runners.runAll();
    await vi.advanceTimersByTimeAsync(100);
    await ranAll;

    expect({ starts, jestWaits: the("jest").isQueued }).toEqual({ starts: ["jest", "go"], jestWaits: false });
  });

  it("still runs one runner at a time when asked to run all a second time meanwhile", async () => {
    let atOnce = 0;
    let mostAtOnce = 0;
    const counting = async () => {
      mostAtOnce = Math.max(mostAtOnce, ++atOnce);
      const result = await resultIn(100, passed);
      atOnce--;
      return result;
    };
    const { runners } = testRunners(counting, [jest, go, lint]);

    void runners.runAll();
    void runners.runAll();
    await vi.advanceTimersByTimeAsync(1000);

    expect(mostAtOnce).toBe(1);
  });

  it("does not run a runner removed while it waited its turn", async () => {
    const starts: string[] = [];
    const slow = (runner: Runner) => {
      starts.push(runner.name);
      return resultIn(100, passed);
    };
    const { runners, the } = testRunners(slow, [jest, go, lint]);
    void runners.runAll();

    runners.remove(the("go"));
    await vi.advanceTimersByTimeAsync(1000);

    expect(starts).toEqual(["jest", "lint"]);
  });

  it("counts its runners by how each one stands", async () => {
    const endings: Record<string, Promise<Result>> = {
      jest: resultIn(0, passed),
      go: resultIn(0, failed),
      lint: resultIn(1000, passed),
    };
    const { runners, the } = testRunners((runner) => endings[runner.name], [jest, go, lint, { ...lint, name: "e2e" }]);
    for (const name of ["jest", "go", "lint"]) void runners.run(the(name));
    await vi.advanceTimersByTimeAsync(0);

    const counted = (["pass", "fail", "running", "idle", "stopped"] as const).map((status) => runners.count(status));

    expect(counted).toEqual([1, 1, 1, 1, 0]);
  });

  it("adds a runner beside the ones written to its file since the session started, and keeps what the others had done", async () => {
    const { runners, the, listed, file } = testRunners(async () => passed, [jest]);
    await runners.run(the("jest"));
    file.holds = [jest, go];

    const refused = runners.add(lint);

    expect({ refused, listed: listed(), held: file.holds, jest: the("jest").status }).toEqual({
      refused: undefined,
      listed: [jest, go, lint],
      held: [jest, go, lint],
      jest: "pass",
    });
  });

  it("takes in a runner changed or removed in its file before changing another, but not one that is running", async () => {
    const { runners, the, listed, file } = testRunners(() => resultIn(1000, passed), [jest, go, lint]);
    void runners.run(the("lint"));
    file.holds = [{ ...jest, command: ["npx", "jest", "--ci"] }];

    runners.remove(the("jest"));

    expect(listed()).toEqual([lint]);
  });

  it("keeps the runners it had, and saves nothing, while its file cannot be read", () => {
    const { runners, listed, file, kept } = testRunners(async () => passed, [jest]);
    file.problems = ["runners.0: A runner needs a name (test-runners.json)"];
    file.holds = [];

    expect({ refused: typeof runners.add(lint), listed: listed(), kept }).toEqual({
      refused: "string",
      listed: [jest],
      kept: [],
    });
  });

  it("adds a runner after the others, keeps the new list, and says it changed", () => {
    const { runners, listed, kept, changes } = testRunners(() => resultIn(0, passed));

    const refused = runners.add(lint);

    expect({ refused, listed: listed(), kept, changes: changes.count }).toEqual({
      refused: undefined,
      listed: [jest, go, lint],
      kept: [[jest, go, lint]],
      changes: 1,
    });
  });

  it("refuses a runner with no name, no command, or another's name, saying why and keeping nothing", () => {
    const { runners, listed, kept, changes } = testRunners(() => resultIn(0, passed));

    const refusals = [
      runners.add({ name: "", command: ["lint"] }),
      runners.add({ name: "lint", command: [] }),
      runners.add({ name: "jest", command: ["npx", "vitest"] }),
    ];

    expect({
      refused: refusals.map((why) => typeof why),
      distinct: new Set(refusals).size,
      listed: listed(),
      kept,
      changes: changes.count,
    }).toEqual({ refused: ["string", "string", "string"], distinct: 3, listed: [jest, go], kept: [], changes: 0 });
  });

  it("removes a runner and keeps the shorter list, but not one that is running", () => {
    const { runners, the, listed, kept } = testRunners(() => resultIn(1000, passed));
    void runners.run(the("go"));

    const refusals = [runners.remove(the("go")), runners.remove(the("jest"))];

    expect({ refused: refusals.map((why) => typeof why), listed: listed(), kept }).toEqual({
      refused: ["string", "undefined"],
      listed: [go],
      kept: [[go]],
    });
  });

  it("forgets a removed runner's result, so a new runner of that name starts with none", async () => {
    const { runners, the } = testRunners(() => resultIn(100, passed));
    void runners.run(the("jest"));
    await vi.advanceTimersByTimeAsync(100);

    runners.remove(the("jest"));
    runners.add(jest);

    expect(the("jest").status).toBe("idle");
  });

  it("forgets a changed runner's result, which was of the runner as it was", async () => {
    const { runners, the } = testRunners(() => resultIn(100, passed));
    void runners.run(the("jest"));
    await vi.advanceTimersByTimeAsync(100);

    runners.change(the("jest"), { name: "jest", command: ["npx", "jest", "--ci"] });

    expect(the("jest").status).toBe("idle");
  });

  it("changes a runner where it stands, keeping the list, and may keep its own name", () => {
    const { runners, the, listed, kept } = testRunners(() => resultIn(0, passed));
    const faster = { name: "jest", command: ["npx", "vitest"] };

    const refused = runners.change(the("jest"), faster);

    expect({ refused, listed: listed(), kept }).toEqual({
      refused: undefined,
      listed: [faster, go],
      kept: [[faster, go]],
    });
  });

  it("refuses to change a runner that is running, or into one with no command or another's name", () => {
    const { runners, the, listed, kept } = testRunners(() => resultIn(1000, passed));
    void runners.run(the("go"));

    const refusals = [
      runners.change(the("go"), { name: "go", command: ["go", "vet"] }),
      runners.change(the("jest"), { name: "jest", command: [] }),
      runners.change(the("jest"), { name: "go", command: ["npx", "jest"] }),
    ];

    expect({ refused: refusals.map((why) => typeof why), listed: listed(), kept }).toEqual({
      refused: ["string", "string", "string"],
      listed: [jest, go],
      kept: [],
    });
  });

  it("stops everything at once: what runs is stopped, the queue starts nothing more, and nothing is kept or said", async () => {
    const starts: string[] = [];
    const signals: AbortSignal[] = [];
    const failing = (runner: Runner, signal: AbortSignal) => {
      starts.push(runner.name);
      signals.push(signal);
      return resultIn(100, failed);
    };
    const { runners, the, told, changes } = testRunners(failing);
    void runners.runAll();
    const changesBefore = changes.count;

    runners.stopAll();
    await vi.advanceTimersByTimeAsync(1000);

    expect({
      starts,
      stopped: signals[0].aborted,
      told,
      changes: changes.count - changesBefore,
      kept: the("jest").readOutput(),
    }).toEqual({ starts: ["jest"], stopped: true, told: [], changes: 0, kept: undefined });
  });
});
