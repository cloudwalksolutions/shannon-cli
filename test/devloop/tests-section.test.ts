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
      { busy: true, rows: ["⠋ jest"] },
      { busy: false, rows: ["✓ jest      1.2s"] },
    ]);
  });

  it("shows a failed runner's last output on enter", async () => {
    const shown: string[][] = [];
    const runTest = async (): Promise<Result> => ({ status: "fail", output: "expected 2 to be 3\n", ms: 10 });
    const section = openTests({ runTest, showOutput: (title, text) => shown.push([title, text]) });
    press(section, "r");
    await vi.advanceTimersByTimeAsync(0);

    press(section, CONFIRM);

    expect(shown).toEqual([["jest output", "expected 2 to be 3\n"]]);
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

    press(section, "r");
    await vi.advanceTimersByTimeAsync(0);
    press(section, "t");
    press(section, "r");
    await vi.advanceTimersByTimeAsync(0);

    expect({ told, saved, title: section.title() }).toEqual({
      told: ["Test runner jest failed: npx jest\n\nexpected 2 to be 3"],
      saved: [false],
      title: "Tests",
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

  it("ignores a start for a runner that is already running", () => {
    let starts = 0;
    const runTest = () => {
      starts++;
      return new Promise<Result>(() => {});
    };
    const section = openTests({ runTest });

    press(section, "r");
    press(section, "r");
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
    press(section, "r");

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
