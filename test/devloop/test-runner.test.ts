import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "../../cmd/agent/extensions/devloop/runners.ts";
import { TestRunner } from "../../cmd/agent/extensions/devloop/test-runner.ts";

const jest = { name: "jest", command: ["npx", "jest"] };

const passed: Result = { status: "pass", output: "", ms: 10 };

const resultIn = (ms: number, result: Result) =>
  new Promise<Result>((resolve) => setTimeout(() => resolve(result), ms));

const runnerThat = (run: (signal: AbortSignal) => Promise<Result>) =>
  new TestRunner(jest, { run: (_definition, signal) => run(signal), now: () => Date.now() });

describe("TestRunner", () => {
  beforeEach(() => vi.useFakeTimers({ now: 5000 }));
  afterEach(() => vi.useRealTimers());

  it("is idle until it runs, then running with its time so far, then as its run went", async () => {
    const runner = runnerThat(() => resultIn(1000, passed));
    const seen = () => ({ status: runner.status, elapsed: runner.elapsed(), last: runner.last });
    const before = seen();

    void runner.run();
    await vi.advanceTimersByTimeAsync(400);
    const whileRunning = seen();
    await vi.advanceTimersByTimeAsync(600);

    expect([before, whileRunning, seen()]).toEqual([
      { status: "idle", elapsed: undefined, last: undefined },
      { status: "running", elapsed: 400, last: undefined },
      { status: "pass", elapsed: undefined, last: passed },
    ]);
  });

  it("stops at once, stopping its command, and keeps no result of the stopped run", async () => {
    const signals: AbortSignal[] = [];
    const runner = runnerThat((signal) => {
      signals.push(signal);
      return resultIn(1000, passed);
    });
    void runner.run();

    runner.stop();
    const atOnce = { status: runner.status, commandStopped: signals[0].aborted };
    await vi.advanceTimersByTimeAsync(1000);

    expect([atOnce, runner.status]).toEqual([{ status: "idle", commandStopped: true }, "idle"]);
  });

  it("starts its command once while it is running, saying whether this start ran to its end", async () => {
    let starts = 0;
    const runner = runnerThat(() => {
      starts++;
      return resultIn(100, passed);
    });

    const ran = [runner.run(), runner.run()];
    await vi.advanceTimersByTimeAsync(100);

    expect({ starts, ran: await Promise.all(ran) }).toEqual({ starts: 1, ran: [true, false] });
  });

  it("waits its turn once queued, until it runs or is stopped", () => {
    const run = runnerThat(() => resultIn(100, passed));
    const stopped = runnerThat(() => resultIn(100, passed));
    run.queue();
    stopped.queue();
    const queued = [run.isQueued, stopped.isQueued];

    void run.run();
    stopped.stop();

    expect([queued, [run.isQueued, stopped.isQueued]]).toEqual([
      [true, true],
      [false, false],
    ]);
  });

  it("stops its command when everything is stopped, and keeps no result of that run", async () => {
    const everything = new AbortController();
    const signals: AbortSignal[] = [];
    const runner = runnerThat((signal) => {
      signals.push(signal);
      return resultIn(100, passed);
    });
    const running = runner.run(everything.signal);

    everything.abort();
    await vi.advanceTimersByTimeAsync(100);

    expect({ commandStopped: signals[0].aborted, ran: await running, last: runner.last }).toEqual({
      commandStopped: true,
      ran: false,
      last: undefined,
    });
  });

  it("keeps its last result while it runs again", async () => {
    const runner = runnerThat(() => resultIn(100, passed));
    void runner.run();
    await vi.advanceTimersByTimeAsync(100);

    void runner.run();

    expect({ status: runner.status, last: runner.last }).toEqual({ status: "running", last: passed });
  });

  it("describes its failure by its command and the last 40 lines it printed, and nothing while it has not failed", async () => {
    const output = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
    const runner = runnerThat(async () => ({ status: "fail", output, ms: 10 }));
    const before = runner.failureReport();

    await runner.run();

    expect([before, runner.failureReport()?.split("\n")]).toEqual([
      undefined,
      ["Test runner jest failed: npx jest", "", ...Array.from({ length: 40 }, (_, i) => `line ${i + 11}`)],
    ]);
  });
});
