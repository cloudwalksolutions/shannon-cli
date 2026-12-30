import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunnerDefinition, RunResult } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { TestRunner } from "../../cmd/agent/extensions/devloop/test-runner.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { spyReports } from "./panels.ts";

const jest = { name: "jest", command: ["npx", "jest"] };

const go = { name: "go", command: ["go", "test"] };

const lint = { name: "lint", command: ["npm", "run", "lint"] };

const passed: RunResult = { status: "pass", output: "", ms: 10 };

const failed: RunResult = { status: "fail", output: "expected 2 to be 3", ms: 200 };

const resolveAfter = (ms: number, result: RunResult) =>
  new Promise<RunResult>((resolve) => setTimeout(() => resolve(result), ms));

function buildTestRunners(
  run: (runner: RunnerDefinition, signal: AbortSignal) => Promise<RunResult>,
  definitions = [jest, go],
) {
  const { reports, told } = spyReports();
  const changes = { count: 0 };
  const kept: RunnerDefinition[][] = [];
  const file = {
    loaded: definitions as RunnerDefinition[] | undefined,
    problems: [] as string[],
    load: () => ({ definitions: file.loaded, problems: file.problems }),
    save: (list: RunnerDefinition[]) => {
      if (file.problems.length > 0) return "test-runners.json could not be read; fix it first";
      kept.push(list);
      file.loaded = list;
      return undefined;
    },
  };
  const runners = new TestRunners(definitions, {
    run,
    reports,
    redraw: () => changes.count++,
    file,
  });
  const findRunner = (name: string) =>
    runners.all?.find((runner) => runner.name === name) as TestRunner;
  const listDefinitions = () => runners.all?.map((runner) => runner.toDefinition());
  return { runners, findRunner, listDefinitions, told, changes, kept, file };
}

describe("a project's test runners", () => {
  beforeEach(() => vi.useFakeTimers({ now: 5000 }));
  afterEach(() => vi.useRealTimers());

  it("take in what was written to the file since when they are reloaded, one that is running staying listed, and redraw", () => {
    const { runners, findRunner, listDefinitions, file, changes } = buildTestRunners(() =>
      resolveAfter(1000, passed),
    );
    void runners.run(findRunner("go"));
    file.loaded = [lint];
    const before = changes.count;

    runners.reload();

    expect({ listed: listDefinitions(), redrawn: changes.count > before }).toEqual({
      listed: [lint, go],
      redrawn: true,
    });
  });

  it("has a runner running until its result is in, and says it changed when it starts and when that is in", async () => {
    const { runners, findRunner, changes } = buildTestRunners(() => resolveAfter(1000, passed));
    const seen = () => ({
      status: findRunner("jest").status,
      any: runners.isAnyRunning(),
      changes: changes.count,
    });

    void runners.run(findRunner("jest"));
    const whileRunning = seen();
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, seen()]).toEqual([
      { status: "running", any: true, changes: 1 },
      { status: "pass", any: false, changes: 2 },
    ]);
  });

  it("reports each finished run once, even when started twice", async () => {
    const results = [failed, passed];
    const { runners, findRunner, told } = buildTestRunners(() =>
      resolveAfter(100, results.shift() ?? passed),
    );
    const reports: string[] = [];

    for (let round = 0; round < 2; round++) {
      void runners.run(findRunner("jest"));
      void runners.run(findRunner("jest"));
      await vi.advanceTimersByTimeAsync(100);
      reports.push(findRunner("jest").buildReport());
    }

    expect(told).toEqual(reports);
  });

  it("stops a runner, reporting nothing of the stopped run", async () => {
    const { runners, findRunner, told } = buildTestRunners(() => resolveAfter(1000, failed));
    void runners.run(findRunner("jest"));

    findRunner("jest").stop();
    await vi.advanceTimersByTimeAsync(1000);

    expect({ status: findRunner("jest").status, told }).toEqual({ status: "stopped", told: [] });
  });

  it("runs all its runners one after another, the rest queued meanwhile, skipping one stopped while it waited", async () => {
    const starts: string[] = [];
    const slow = (runner: RunnerDefinition) => {
      starts.push(runner.name);
      return resolveAfter(100, passed);
    };
    const { runners, findRunner } = buildTestRunners(slow, [jest, go, lint]);

    void runners.runAll();
    const queued = ["jest", "go", "lint"].map((name) => findRunner(name).isQueued);
    findRunner("go").stop();
    await vi.advanceTimersByTimeAsync(100);
    const afterTheFirst = [...starts];
    await vi.advanceTimersByTimeAsync(100);

    expect({
      queued,
      afterTheFirst,
      starts,
      goRan: findRunner("go").readLastMs() !== undefined,
    }).toEqual({
      queued: [false, true, true],
      afterTheFirst: ["jest", "lint"],
      starts: ["jest", "lint"],
      goRan: false,
    });
  });

  it("runs all but a runner whose stopped command is still ending, which it neither starts nor waits for", async () => {
    const starts: string[] = [];
    const jestNeverEnds = (runner: RunnerDefinition) => {
      starts.push(runner.name);
      return runner.name === "jest" ? new Promise<RunResult>(() => {}) : resolveAfter(100, passed);
    };
    const { runners, findRunner } = buildTestRunners(jestNeverEnds);
    void runners.run(findRunner("jest"));
    findRunner("jest").stop();

    const ranAll = runners.runAll();
    await vi.advanceTimersByTimeAsync(100);
    await ranAll;

    expect({ starts, jestWaits: findRunner("jest").isQueued }).toEqual({
      starts: ["jest", "go"],
      jestWaits: false,
    });
  });

  it("still runs one runner at a time when asked to run all a second time meanwhile", async () => {
    let atOnce = 0;
    let mostAtOnce = 0;
    const counting = async () => {
      mostAtOnce = Math.max(mostAtOnce, ++atOnce);
      const result = await resolveAfter(100, passed);
      atOnce--;
      return result;
    };
    const { runners } = buildTestRunners(counting, [jest, go, lint]);

    void runners.runAll();
    void runners.runAll();
    await vi.advanceTimersByTimeAsync(1000);

    expect(mostAtOnce).toBe(1);
  });

  it("does not run a runner removed while it waited its turn", async () => {
    const starts: string[] = [];
    const slow = (runner: RunnerDefinition) => {
      starts.push(runner.name);
      return resolveAfter(100, passed);
    };
    const { runners, findRunner } = buildTestRunners(slow, [jest, go, lint]);
    void runners.runAll();

    runners.remove(findRunner("go"));
    await vi.advanceTimersByTimeAsync(1000);

    expect(starts).toEqual(["jest", "lint"]);
  });

  it("counts its runners by how each one stands", async () => {
    const endings: Record<string, Promise<RunResult>> = {
      jest: resolveAfter(0, passed),
      go: resolveAfter(0, failed),
      lint: resolveAfter(1000, passed),
    };
    const { runners, findRunner } = buildTestRunners(
      (runner) => endings[runner.name],
      [jest, go, lint, { ...lint, name: "e2e" }],
    );
    for (const name of ["jest", "go", "lint"]) void runners.run(findRunner(name));
    await vi.advanceTimersByTimeAsync(0);

    const counted = (["pass", "fail", "running", "idle", "stopped"] as const).map((status) =>
      runners.count(status),
    );

    expect(counted).toEqual([1, 1, 1, 1, 0]);
  });

  it("adds a runner beside the ones written to its file since the session started, and keeps what the others had done", async () => {
    const { runners, findRunner, listDefinitions, file } = buildTestRunners(
      async () => passed,
      [jest],
    );
    await runners.run(findRunner("jest"));
    file.loaded = [jest, go];

    const refused = runners.add(lint);

    expect({
      refused,
      listed: listDefinitions(),
      held: file.loaded,
      jest: findRunner("jest").status,
    }).toEqual({
      refused: undefined,
      listed: [jest, go, lint],
      held: [jest, go, lint],
      jest: "pass",
    });
  });

  it("takes in a runner changed or removed in its file before changing another, but not one that is running", async () => {
    const { runners, findRunner, listDefinitions, file } = buildTestRunners(
      () => resolveAfter(1000, passed),
      [jest, go, lint],
    );
    void runners.run(findRunner("lint"));
    file.loaded = [{ ...jest, command: ["npx", "jest", "--ci"] }];

    runners.remove(findRunner("jest"));

    expect(listDefinitions()).toEqual([lint]);
  });

  it("keeps the runners it had, and saves nothing, while its file cannot be read", () => {
    const { runners, listDefinitions, file, kept } = buildTestRunners(async () => passed, [jest]);
    file.problems = ["runners.0: A runner needs a name (test-runners.json)"];
    file.loaded = [];

    expect({ refused: typeof runners.add(lint), listed: listDefinitions(), kept }).toEqual({
      refused: "string",
      listed: [jest],
      kept: [],
    });
  });

  it("adds a runner after the others, keeps the new list, and says it changed", () => {
    const { runners, listDefinitions, kept, changes } = buildTestRunners(() =>
      resolveAfter(0, passed),
    );

    const refused = runners.add(lint);

    expect({ refused, listed: listDefinitions(), kept, changes: changes.count }).toEqual({
      refused: undefined,
      listed: [jest, go, lint],
      kept: [[jest, go, lint]],
      changes: 1,
    });
  });

  it("refuses a runner with no name, no command, or another's name, saying why and keeping nothing", () => {
    const { runners, listDefinitions, kept, changes } = buildTestRunners(() =>
      resolveAfter(0, passed),
    );

    const refusals = [
      runners.add({ name: "", command: ["lint"] }),
      runners.add({ name: "lint", command: [] }),
      runners.add({ name: "jest", command: ["npx", "vitest"] }),
    ];

    expect({
      refused: refusals.map((why) => typeof why),
      distinct: new Set(refusals).size,
      listed: listDefinitions(),
      kept,
      changes: changes.count,
    }).toEqual({
      refused: ["string", "string", "string"],
      distinct: 3,
      listed: [jest, go],
      kept: [],
      changes: 0,
    });
  });

  it("removes a runner and keeps the shorter list, but not one that is running", () => {
    const { runners, findRunner, listDefinitions, kept } = buildTestRunners(() =>
      resolveAfter(1000, passed),
    );
    void runners.run(findRunner("go"));

    const refusals = [runners.remove(findRunner("go")), runners.remove(findRunner("jest"))];

    expect({ refused: refusals.map((why) => typeof why), listed: listDefinitions(), kept }).toEqual(
      {
        refused: ["string", "undefined"],
        listed: [go],
        kept: [[go]],
      },
    );
  });

  it("forgets a removed runner's result, so a new runner of that name starts with none", async () => {
    const { runners, findRunner } = buildTestRunners(() => resolveAfter(100, passed));
    void runners.run(findRunner("jest"));
    await vi.advanceTimersByTimeAsync(100);

    runners.remove(findRunner("jest"));
    runners.add(jest);

    expect(findRunner("jest").status).toBe("idle");
  });

  it("forgets a changed runner's result, which was of the runner as it was", async () => {
    const { runners, findRunner } = buildTestRunners(() => resolveAfter(100, passed));
    void runners.run(findRunner("jest"));
    await vi.advanceTimersByTimeAsync(100);

    runners.change(findRunner("jest"), { name: "jest", command: ["npx", "jest", "--ci"] });

    expect(findRunner("jest").status).toBe("idle");
  });

  it("changes a runner where it stands, keeping the list, and may keep its own name", () => {
    const { runners, findRunner, listDefinitions, kept } = buildTestRunners(() =>
      resolveAfter(0, passed),
    );
    const faster = { name: "jest", command: ["npx", "vitest"] };

    const refused = runners.change(findRunner("jest"), faster);

    expect({ refused, listed: listDefinitions(), kept }).toEqual({
      refused: undefined,
      listed: [faster, go],
      kept: [[faster, go]],
    });
  });

  it("refuses to change a runner that is running, or into one with no command or another's name", () => {
    const { runners, findRunner, listDefinitions, kept } = buildTestRunners(() =>
      resolveAfter(1000, passed),
    );
    void runners.run(findRunner("go"));

    const refusals = [
      runners.change(findRunner("go"), { name: "go", command: ["go", "vet"] }),
      runners.change(findRunner("jest"), { name: "jest", command: [] }),
      runners.change(findRunner("jest"), { name: "go", command: ["npx", "jest"] }),
    ];

    expect({ refused: refusals.map((why) => typeof why), listed: listDefinitions(), kept }).toEqual(
      {
        refused: ["string", "string", "string"],
        listed: [jest, go],
        kept: [],
      },
    );
  });

  it("stops everything at once: what runs is stopped, the queue starts nothing more, and nothing is kept or said", async () => {
    const starts: string[] = [];
    const signals: AbortSignal[] = [];
    const failing = (runner: RunnerDefinition, signal: AbortSignal) => {
      starts.push(runner.name);
      signals.push(signal);
      return resolveAfter(100, failed);
    };
    const { runners, findRunner, told, changes } = buildTestRunners(failing);
    void runners.runAll();
    const changesBefore = changes.count;

    runners.stopAll();
    await vi.advanceTimersByTimeAsync(1000);

    expect({
      starts,
      stopped: signals[0].aborted,
      told,
      changes: changes.count - changesBefore,
      kept: findRunner("jest").readOutput(),
    }).toEqual({ starts: ["jest"], stopped: true, told: [], changes: 0, kept: undefined });
  });
});
