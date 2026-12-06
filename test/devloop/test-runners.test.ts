import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";

const jest = { name: "jest", command: ["npx", "jest"] };

const go = { name: "go", command: ["go", "test"] };

const passed: Result = { status: "pass", output: "", ms: 10 };

const failed: Result = { status: "fail", output: "expected 2 to be 3", ms: 200 };

const resultIn = (ms: number, result: Result) =>
  new Promise<Result>((resolve) => setTimeout(() => resolve(result), ms));

function testRunners(run: (runner: Runner, signal: AbortSignal) => Promise<Result>, all = [jest, go]) {
  const told: string[] = [];
  const changes = { count: 0 };
  const reports = new FailureReports(
    toggle(true, () => {}),
    (failure) => told.push(failure),
  );
  const kept: Runner[][] = [];
  const runners = new TestRunners(all, {
    run,
    reports,
    changed: () => changes.count++,
    now: () => Date.now(),
    keep: (list) => kept.push(list),
  });
  return { runners, told, changes, kept };
}

describe("TestRunners", () => {
  beforeEach(() => vi.useFakeTimers({ now: 5000 }));
  afterEach(() => vi.useRealTimers());

  it("has a runner running from when it started until its result is in, then keeps that result", async () => {
    const { runners, changes } = testRunners(() => resultIn(1000, passed));
    const seen = () => ({ state: runners.stateOf("jest"), any: runners.anyRunning(), changes: changes.count });

    void runners.run(jest);
    const whileRunning = seen();
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, seen()]).toEqual([
      { state: { startedAt: 5000, queued: false }, any: true, changes: 0 },
      { state: { queued: false, last: passed }, any: false, changes: 1 },
    ]);
  });

  it("reports a failed run to the agent, and does not start a runner that is already running", async () => {
    const starts: string[] = [];
    const failing = (runner: Runner) => {
      starts.push(runner.name);
      return resultIn(100, failed);
    };
    const { runners, told } = testRunners(failing);

    void runners.run(jest);
    void runners.run(jest);
    await vi.advanceTimersByTimeAsync(100);

    expect({ starts, told }).toEqual({
      starts: ["jest"],
      told: ["Test runner jest failed: npx jest\n\nexpected 2 to be 3"],
    });
  });

  it("keeps a runner's last result while it runs again", async () => {
    const { runners } = testRunners(() => resultIn(100, failed));
    void runners.run(jest);
    await vi.advanceTimersByTimeAsync(100);

    void runners.run(jest);

    expect(runners.stateOf("jest")).toEqual({ startedAt: 5100, queued: false, last: failed });
  });

  it("stops a runner by aborting it, at once no longer running, and keeps no result of the stopped run", async () => {
    const signals: AbortSignal[] = [];
    const slow = (_runner: Runner, signal: AbortSignal) => {
      signals.push(signal);
      return resultIn(1000, passed);
    };
    const { runners } = testRunners(slow);
    void runners.run(jest);

    runners.stop(jest);
    const atOnce = { state: runners.stateOf("jest"), aborted: signals[0].aborted };
    await vi.advanceTimersByTimeAsync(1000);

    expect([atOnce, runners.stateOf("jest")]).toEqual([{ state: { queued: false }, aborted: true }, { queued: false }]);
  });

  it("runs all its runners one after another, the rest queued meanwhile, skipping one stopped while it waited", async () => {
    const starts: string[] = [];
    const lint = { name: "lint", command: ["lint"] };
    const slow = (runner: Runner) => {
      starts.push(runner.name);
      return resultIn(100, passed);
    };
    const { runners } = testRunners(slow, [jest, go, lint]);

    void runners.runAll();
    const queued = [jest, go, lint].map(({ name }) => runners.stateOf(name).queued);
    runners.stop(go);
    await vi.advanceTimersByTimeAsync(100);
    const afterTheFirst = [...starts];
    await vi.advanceTimersByTimeAsync(100);

    expect({ queued, afterTheFirst, starts, goRan: runners.stateOf("go").last !== undefined }).toEqual({
      queued: [false, true, true],
      afterTheFirst: ["jest", "lint"],
      starts: ["jest", "lint"],
      goRan: false,
    });
  });

  it("adds a runner after the others, keeps the new list, and says it changed", () => {
    const { runners, kept, changes } = testRunners(() => resultIn(0, passed));
    const lint = { name: "lint", command: ["npm", "run", "lint"] };

    const refused = runners.add(lint);

    expect({ refused, all: runners.all, kept, changes: changes.count }).toEqual({
      refused: undefined,
      all: [jest, go, lint],
      kept: [[jest, go, lint]],
      changes: 1,
    });
  });

  it("refuses a runner with no name, no command, or another's name, saying why and keeping nothing", () => {
    const { runners, kept, changes } = testRunners(() => resultIn(0, passed));

    const refusals = [
      runners.add({ name: "", command: ["lint"] }),
      runners.add({ name: "lint", command: [] }),
      runners.add({ name: "jest", command: ["npx", "vitest"] }),
    ];

    expect({
      refused: refusals.map((why) => typeof why),
      distinct: new Set(refusals).size,
      all: runners.all,
      kept,
      changes: changes.count,
    }).toEqual({ refused: ["string", "string", "string"], distinct: 3, all: [jest, go], kept: [], changes: 0 });
  });

  it("removes a runner and keeps the shorter list, but not one that is running", () => {
    const { runners, kept } = testRunners(() => resultIn(1000, passed));
    void runners.run(go);

    const refusals = [runners.remove(go), runners.remove(jest)];

    expect({ refused: refusals.map((why) => typeof why), all: runners.all, kept }).toEqual({
      refused: ["string", "undefined"],
      all: [go],
      kept: [[go]],
    });
  });

  it("forgets a removed runner's result, so a new runner of that name starts with none", async () => {
    const { runners } = testRunners(() => resultIn(100, passed));
    void runners.run(jest);
    await vi.advanceTimersByTimeAsync(100);

    runners.remove(jest);
    runners.add(jest);

    expect(runners.stateOf("jest")).toEqual({ queued: false });
  });

  it("forgets a changed runner's result, which was of the runner as it was", async () => {
    const { runners } = testRunners(() => resultIn(100, passed));
    void runners.run(jest);
    await vi.advanceTimersByTimeAsync(100);

    runners.change(jest, { name: "jest", command: ["npx", "jest", "--ci"] });

    expect(runners.stateOf("jest")).toEqual({ queued: false });
  });

  it("changes a runner where it stands, keeping the list, and may keep its own name", () => {
    const { runners, kept } = testRunners(() => resultIn(0, passed));
    const faster = { name: "jest", command: ["npx", "vitest"] };

    const refused = runners.change(jest, faster);

    expect({ refused, all: runners.all, kept }).toEqual({
      refused: undefined,
      all: [faster, go],
      kept: [[faster, go]],
    });
  });

  it("refuses to change a runner that is running, or into one with no command or another's name", () => {
    const { runners, kept } = testRunners(() => resultIn(1000, passed));
    void runners.run(go);

    const refusals = [
      runners.change(go, { name: "go", command: ["go", "vet"] }),
      runners.change(jest, { name: "jest", command: [] }),
      runners.change(jest, { name: "go", command: ["npx", "jest"] }),
    ];

    expect({ refused: refusals.map((why) => typeof why), all: runners.all, kept }).toEqual({
      refused: ["string", "string", "string"],
      all: [jest, go],
      kept: [],
    });
  });

  it("stops everything at once: what runs is aborted, the queue starts nothing more, and nothing is kept or said", async () => {
    const starts: string[] = [];
    const signals: AbortSignal[] = [];
    const failing = (runner: Runner, signal: AbortSignal) => {
      starts.push(runner.name);
      signals.push(signal);
      return resultIn(100, failed);
    };
    const { runners, told, changes } = testRunners(failing);
    void runners.runAll();

    runners.stopAll();
    await vi.advanceTimersByTimeAsync(1000);

    expect({
      starts,
      aborted: signals[0].aborted,
      told,
      changes: changes.count,
      kept: runners.stateOf("jest").last,
    }).toEqual({ starts: ["jest"], aborted: true, told: [], changes: 0, kept: undefined });
  });
});
