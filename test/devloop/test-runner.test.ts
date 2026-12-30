import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Job } from "../../cmd/agent/extensions/devloop/job.ts";
import type { RunResult } from "../../cmd/agent/extensions/devloop/runners.ts";
import { TestRunner } from "../../cmd/agent/extensions/devloop/test-runner.ts";

const jest = { name: "jest", command: ["npx", "jest"] };

const passed: RunResult = { status: "pass", output: "", ms: 10 };

const resolveAfter = (ms: number, result: RunResult) =>
  new Promise<RunResult>((resolve) => setTimeout(() => resolve(result), ms));

const buildRunner = (run: (signal: AbortSignal) => Promise<RunResult>) =>
  new TestRunner(jest, (_definition, signal) => run(signal));

describe("a test runner", () => {
  beforeEach(() => vi.useFakeTimers({ now: 5000 }));
  afterEach(() => vi.useRealTimers());

  it("is idle until it runs, then running with its time so far, then as its run went", async () => {
    const runner = buildRunner(() => resolveAfter(1000, passed));
    const readState = () => ({
      status: runner.status,
      elapsed: runner.readElapsedMs(),
      lastMs: runner.readLastMs(),
    });
    const before = readState();

    void runner.run();
    await vi.advanceTimersByTimeAsync(400);
    const whileRunning = readState();
    await vi.advanceTimersByTimeAsync(600);

    expect([before, whileRunning, readState()]).toEqual([
      { status: "idle", elapsed: undefined, lastMs: undefined },
      { status: "running", elapsed: 400, lastMs: undefined },
      { status: "pass", elapsed: undefined, lastMs: passed.ms },
    ]);
  });

  it("counts how long it has run rightly when the machine's date is set back meanwhile", async () => {
    const runner = buildRunner(() => resolveAfter(2000, passed));
    void runner.run();
    await vi.advanceTimersByTimeAsync(1000);

    vi.setSystemTime(0);
    await vi.advanceTimersByTimeAsync(500);

    expect(runner.readElapsedMs()).toBe(1500);
  });

  it("is stopping, its command told to stop at once, until that command has ended, and stopped from then", async () => {
    const signals: AbortSignal[] = [];
    const runner = buildRunner((signal) => {
      signals.push(signal);
      return resolveAfter(1000, passed);
    });
    void runner.run();

    runner.stop();
    const whileItEnds = { status: runner.status, commandStopped: signals[0].aborted };
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileItEnds, runner.status]).toEqual([
      { status: "stopping", commandStopped: true },
      "stopped",
    ]);
  });

  it("holds what its command has printed so far while it runs, and not the run before's", async () => {
    const printing: ((output: string) => void)[] = [];
    const runner = new TestRunner(jest, (_definition, _signal, onOutput) => {
      printing.push(onOutput);
      return resolveAfter(1000, { ...passed, output: "9 of 9 specs\n" });
    });
    void runner.run();
    await vi.advanceTimersByTimeAsync(1000);
    void runner.run();
    const asItStartsAgain = runner.readOutput();

    printing[1]("3 of 9 specs\n");

    expect({ asItStartsAgain, whileItRuns: runner.readOutput() }).toEqual({
      asItStartsAgain: "",
      whileItRuns: "3 of 9 specs\n",
    });
  });

  it("tells whoever watches its output each time more is printed, until they stop watching", async () => {
    const printing: ((output: string) => void)[] = [];
    const runner = new TestRunner(jest, (_definition, _signal, onOutput) => {
      printing.push(onOutput);
      return resolveAfter(1000, passed);
    });
    const seen: string[] = [];
    void runner.run();

    const stopWatching = runner.watchOutput((output) => seen.push(output));
    printing[0]("1 of 9\n");
    printing[0]("1 of 9\n2 of 9\n");
    stopWatching();
    printing[0]("1 of 9\n2 of 9\n3 of 9\n");

    expect(seen).toEqual(["1 of 9\n", "1 of 9\n2 of 9\n"]);
  });

  it("keeps what its command had printed when it was stopped, and how long it ran", async () => {
    const runner = buildRunner(
      (signal) =>
        new Promise<RunResult>((resolve) =>
          signal.addEventListener("abort", () =>
            resolve({ status: "fail", output: "3 of 9 specs\n", ms: 300 }),
          ),
        ),
    );
    void runner.run();
    await vi.advanceTimersByTimeAsync(300);

    runner.stop();
    await vi.advanceTimersByTimeAsync(0);

    expect({ status: runner.status, output: runner.readOutput(), ms: runner.readLastMs() }).toEqual(
      {
        status: "stopped",
        output: "3 of 9 specs\n",
        ms: 300,
      },
    );
  });

  it("does not start again while its stopped command is still ending, and does once that has ended", async () => {
    const endings: (() => void)[] = [];
    const runner = buildRunner(
      () =>
        new Promise<RunResult>((resolve) =>
          endings.push(() => resolve({ status: "fail", output: "", ms: 0 })),
        ),
    );
    void runner.run();
    runner.stop();

    const startedWhileEnding = await runner.run();
    const startsWhileEnding = endings.length;
    endings[0]();
    await vi.advanceTimersByTimeAsync(0);
    void runner.run();

    expect({ startedWhileEnding, startsWhileEnding, startsInAll: endings.length }).toEqual({
      startedWhileEnding: undefined,
      startsWhileEnding: 1,
      startsInAll: 2,
    });
  });

  it("starts its command once while it is running, answering the result only to the start that ran it", async () => {
    let starts = 0;
    const runner = buildRunner(() => {
      starts++;
      return resolveAfter(100, passed);
    });

    const ran = [runner.run(), runner.run()];
    await vi.advanceTimersByTimeAsync(100);

    expect({ starts, ran: await Promise.all(ran) }).toEqual({
      starts: 1,
      ran: [passed, undefined],
    });
  });

  it("waits its turn once queued, until it runs or is stopped", () => {
    const run = buildRunner(() => resolveAfter(100, passed));
    const stopped = buildRunner(() => resolveAfter(100, passed));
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
    const runner = buildRunner((signal) => {
      signals.push(signal);
      return resolveAfter(100, passed);
    });
    const running = runner.run(everything.signal);

    everything.abort();
    await vi.advanceTimersByTimeAsync(100);

    expect({
      commandStopped: signals[0].aborted,
      ran: await running,
      kept: runner.readOutput(),
    }).toEqual({
      commandStopped: true,
      ran: undefined,
      kept: undefined,
    });
  });

  it("keeps its last result while it runs again", async () => {
    const runner = buildRunner(() => resolveAfter(100, passed));
    void runner.run();
    await vi.advanceTimersByTimeAsync(100);

    void runner.run();

    expect({ status: runner.status, lastMs: runner.readLastMs() }).toEqual({
      status: "running",
      lastMs: passed.ms,
    });
  });

  it("quotes a part of its command that holds spaces when it describes its failure, as the panel shows it", async () => {
    const shellRunner = new TestRunner(
      { name: "all", command: ["sh", "-c", "npm test"] },
      async () => ({
        status: "fail",
        output: "",
        ms: 10,
        code: 1,
      }),
    );

    await shellRunner.run();

    expect(shellRunner.buildReport()?.split("\n")[0]).toBe(
      "Test runner all failed: sh -c 'npm test' exited with 1",
    );
  });

  it("describes its failure as a job's when it runs one of the project's jobs", async () => {
    const migrate = new Job({ name: "migrate", command: ["make", "migrate"] }, async () => ({
      status: "fail",
      output: "",
      ms: 10,
      code: 2,
    }));

    await migrate.run();

    expect(migrate.buildReport()?.split("\n")[0]).toBe(
      "Job migrate failed: make migrate exited with 2",
    );
  });

  it("describes its failure in plain text and at most 4000 characters of what it printed, however long its last line", async () => {
    const output = `\x1b[31mFAIL\x1b[0m ${"x".repeat(70_000)}THE END`;
    const runner = buildRunner(async () => ({ status: "fail", output, ms: 10 }));

    await runner.run();

    const [, , ...printed] = runner.buildReport()?.split("\n") ?? [];
    expect({
      printed: printed.join("\n").length,
      end: printed.at(-1)?.slice(-8),
      coloured: printed.join().includes("\x1b"),
    }).toEqual({
      printed: 4000,
      end: "xTHE END",
      coloured: false,
    });
  });

  it.each([
    [{ code: 3 }, "Test runner jest failed: npx jest exited with 3"],
    [{ code: 137, signal: "SIGKILL" }, "Test runner jest failed: npx jest was stopped by SIGKILL"],
  ])("says how its command ended, %j, when it describes its failure", async (ended, said) => {
    const runner = buildRunner(async () => ({ status: "fail", output: "", ms: 10, ...ended }));

    await runner.run();

    expect(runner.buildReport()?.split("\n")[0]).toBe(said);
  });

  it.each([
    [
      "passed",
      async () => {
        const runner = buildRunner(async () => ({
          status: "pass",
          output: "12 passed\n",
          ms: 10,
          code: 0,
        }));
        await runner.run();
        return runner;
      },
      ["Test runner jest passed: npx jest exited with 0", "", "12 passed"],
    ],
    [
      "is still running",
      async () => {
        const runner = new TestRunner(jest, (_definition, _signal, onOutput) => {
          onOutput("1 of 2\n");
          return new Promise<RunResult>(() => {});
        });
        void runner.run();
        return runner;
      },
      ["Test runner jest is running: npx jest", "", "1 of 2"],
    ],
    [
      "was stopped",
      async () => {
        const runner = buildRunner(
          (signal) =>
            new Promise((resolve) =>
              signal.addEventListener("abort", () => resolve({ ...passed, output: "bye\n" })),
            ),
        );
        const running = runner.run();
        runner.stop();
        await running;
        return runner;
      },
      ["Test runner jest was stopped: npx jest", "", "bye"],
    ],
  ])("reports a run that %s", async (_how, reach, said) => {
    const runner = await reach();

    expect(runner.buildReport()?.split("\n")).toEqual(said);
  });

  it("reports a failure with its last 40 lines, or that it has not run", async () => {
    const output = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
    const runner = buildRunner(async () => ({ status: "fail", output, ms: 10 }));
    const before = runner.buildReport();

    await runner.run();

    expect([before, runner.buildReport()?.split("\n")]).toEqual([
      "Test runner jest has not run: npx jest",
      [
        "Test runner jest failed: npx jest",
        "",
        ...Array.from({ length: 40 }, (_, i) => `line ${i + 11}`),
      ],
    ]);
  });
});
