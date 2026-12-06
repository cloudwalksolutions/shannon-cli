import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "../../cmd/agent/extensions/devloop/runners.ts";
import { CONFIRM } from "../../cmd/agent/extensions/devloop/section.ts";
import { type TestsHost, TestsSection } from "../../cmd/agent/extensions/devloop/tests-section.ts";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { press, stubPaint } from "./doubles.ts";

const idle = { focused: false, spin: 0, rows: 8 };

const jest = { name: "jest", command: ["npx", "jest"] };

const jestAndGo = ["jest", "go"].map((name) => ({ name, command: [name] }));

function openTests(given: Partial<TestsHost> = {}) {
  return new TestsSection(stubPaint, {
    runTest: async () => ({ status: "pass", output: "", ms: 0 }),
    tell: () => {},
    showOutput: () => {},
    runners: [jest],
    tellAgent: toggle(true, () => {}),
    changed: () => {},
    ...given,
  });
}

describe("TestsSection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs the chosen test runner on enter, busy and spinning until it reports how it went", async () => {
    const runTest = () =>
      new Promise<Result>((resolve) => setTimeout(() => resolve({ status: "pass", output: "", ms: 1200 }), 1000));
    const section = openTests({ runTest });

    press(section, CONFIRM);
    const whileRunning = { busy: section.busy(), rows: section.render(16, idle) };
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, { busy: section.busy(), rows: section.render(16, idle) }]).toEqual([
      { busy: true, rows: ["⠋ jest        0s"] },
      { busy: false, rows: ["✓ jest      1.2s"] },
    ]);
  });

  it("shows the chosen runner's last output on o, passed or failed, and runs it again on enter", async () => {
    const shown: string[][] = [];
    let runs = 0;
    const runTest = async (): Promise<Result> => ({
      status: ++runs === 1 ? "fail" : "pass",
      output: `run ${runs}\n`,
      ms: 10,
    });
    const section = openTests({ runTest, showOutput: (title, text) => shown.push([title, text]) });

    press(section, "o");
    for (let again = 0; again < 2; again++) {
      press(section, CONFIRM);
      await vi.advanceTimersByTimeAsync(0);
      press(section, "o");
    }

    expect(shown).toEqual([
      ["jest output", "run 1\n"],
      ["jest output", "run 2\n"],
    ]);
  });

  it("tells the agent about a failed runner, and stops telling it on t, saying so", async () => {
    const told: string[] = [];
    const saved: boolean[] = [];
    const runTest = async (): Promise<Result> => ({ status: "fail", output: "expected 2 to be 3\n", ms: 10 });
    const section = openTests({
      runTest,
      tell: (message) => told.push(message),
      tellAgent: toggle(true, (on) => saved.push(on)),
    });

    press(section, CONFIRM);
    await vi.advanceTimersByTimeAsync(0);
    press(section, "t");
    press(section, CONFIRM);
    await vi.advanceTimersByTimeAsync(0);

    expect({ told, saved, title: section.title(), badge: section.badge() }).toEqual({
      told: ["Test runner jest failed: npx jest\n\nexpected 2 to be 3"],
      saved: [false],
      title: "Tests",
      badge: "1/1 · tell agent off",
    });
  });

  it("tells the agent nothing about a runner it stopped, and starts none of the rest of a run-all", async () => {
    const told: string[] = [];
    const started: string[] = [];
    const runTest = (runner: { name: string }, signal: AbortSignal) => {
      started.push(runner.name);
      return new Promise<Result>((resolve) =>
        signal.addEventListener("abort", () => resolve({ status: "fail", output: "terminated", ms: 5 })),
      );
    };
    const section = openTests({ runTest, tell: (message) => told.push(message), runners: jestAndGo });
    press(section, "a");

    section.stop();
    await vi.advanceTimersByTimeAsync(0);

    expect({ told, started }).toEqual({ told: [], started: ["jest"] });
  });

  it("stops the chosen runner on x, telling the agent nothing, and goes on with the rest of a run-all", async () => {
    const started: string[] = [];
    const told: string[] = [];
    const runTest = (runner: { name: string }, signal: AbortSignal) => {
      started.push(runner.name);
      return new Promise<Result>((resolve) =>
        signal.addEventListener("abort", () => resolve({ status: "fail", output: "terminated", ms: 5 })),
      );
    };
    const section = openTests({ runTest, tell: (message) => told.push(message), runners: jestAndGo });
    press(section, "a");
    const waiting = section.render(16, idle);

    press(section, "x");
    await vi.advanceTimersByTimeAsync(0);

    expect({ waiting, started, told, rows: section.render(16, idle) }).toEqual({
      waiting: ["⠋ jest        0s", "· go      queued"],
      started: ["jest", "go"],
      told: [],
      rows: ["· jest", "⠋ go          0s"],
    });
  });

  it("takes the chosen runner out of a run-all on x while it waits its turn", async () => {
    const started: string[] = [];
    const runTest = async (runner: { name: string }): Promise<Result> => {
      started.push(runner.name);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { status: "pass", output: "", ms: 100 };
    };
    const section = openTests({ runTest, runners: jestAndGo });
    press(section, "a");
    section.move(1);

    press(section, "x");
    await vi.advanceTimersByTimeAsync(500);

    expect({ started, rows: section.render(16, idle) }).toEqual({
      started: ["jest"],
      rows: ["✓ jest      0.1s", "· go"],
    });
  });

  it("says whether a move went anywhere", () => {
    const section = openTests({ runners: jestAndGo });

    expect([section.move(-1), section.move(1), section.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row", () => {
    const section = openTests({ runners: jestAndGo });
    section.move(1);

    section.toTop();

    expect(section.badge()).toBe("1/2 · tell agent on");
  });

  it("shows the chosen runner's last output when told to act on it", async () => {
    const shown: string[][] = [];
    const runTest = async (): Promise<Result> => ({ status: "pass", output: "2 passed\n", ms: 10 });
    const section = openTests({ runTest, showOutput: (title, text) => shown.push([title, text]) });
    press(section, CONFIRM);
    await vi.advanceTimersByTimeAsync(0);

    section.actOnChosen();

    expect(shown).toEqual([["jest output", "2 passed\n"]]);
  });

  it("says to double click again for a runner with no output yet, then runs it on the next", () => {
    let starts = 0;
    const runTest = () => {
      starts++;
      return new Promise<Result>(() => {});
    };
    const section = openTests({ runTest });

    section.actOnChosen();
    const asked = { starts, rows: section.render(40, idle) };
    section.actOnChosen();

    expect([asked, { starts, rows: section.render(40, idle) }]).toEqual([
      { starts: 0, rows: ["· jest", "Double click again to run"] },
      { starts: 1, rows: [`⠋ jest${" ".repeat(32)}0s`] },
    ]);
  });

  it("forgets it asked for a second double click once another row is chosen", () => {
    const section = openTests({ runners: jestAndGo });
    section.actOnChosen();

    section.move(1);

    expect(section.render(40, idle)).toEqual(["· jest", "· go"]);
  });

  it("chooses the row clicked", () => {
    const section = openTests({ runners: jestAndGo });
    section.render(40, idle);

    section.chooseRow(1);

    expect(section.badge()).toBe("2/2 · tell agent on");
  });

  it("goes to its last row", () => {
    const section = openTests({ runners: jestAndGo });

    section.toBottom();

    expect(section.badge()).toBe("2/2 · tell agent on");
  });

  it("ignores a start for a runner that is already running", () => {
    let starts = 0;
    const runTest = () => {
      starts++;
      return new Promise<Result>(() => {});
    };
    const section = openTests({ runTest });

    press(section, CONFIRM);
    press(section, CONFIRM);
    press(section, CONFIRM);
    press(section, "a");

    expect(starts).toBe(1);
  });

  it("stops a runner that is still going when it is stopped", () => {
    let signal: AbortSignal | undefined;
    const runTest = (_runner: unknown, given: AbortSignal) => {
      signal = given;
      return new Promise<Result>(() => {});
    };
    const section = openTests({ runTest });
    press(section, CONFIRM);

    section.stop();

    expect(signal?.aborted).toBe(true);
  });

  it("runs every runner on a, one after another", async () => {
    const events: string[] = [];
    const runTest = async (runner: { name: string }): Promise<Result> => {
      events.push(`start ${runner.name}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      events.push(`end ${runner.name}`);
      return { status: "pass", output: "", ms: 100 };
    };
    const section = openTests({ runTest, runners: jestAndGo });

    press(section, "a");
    await vi.advanceTimersByTimeAsync(200);

    expect(events).toEqual(["start jest", "end jest", "start go", "end go"]);
  });
});
