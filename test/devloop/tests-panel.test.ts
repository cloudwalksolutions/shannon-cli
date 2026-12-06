import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIRM } from "../../cmd/agent/extensions/devloop/panel.ts";
import type { Result } from "../../cmd/agent/extensions/devloop/runners.ts";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { press } from "./doubles.ts";
import { openTests } from "./panels.ts";

const idle = { focused: false, spin: 0, rows: 8 };

const answering = (...answers: (string | undefined)[]) => ({
  for: async () => answers.shift(),
  whether: async () => true,
});

const jestAndGo = ["jest", "go"].map((name) => ({ name, command: [name] }));

describe("TestsPanel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs the chosen test runner on enter, busy and spinning until it reports how it went", async () => {
    const runTest = () =>
      new Promise<Result>((resolve) => setTimeout(() => resolve({ status: "pass", output: "", ms: 1200 }), 1000));
    const panel = openTests({ runTest });

    press(panel, CONFIRM);
    const whileRunning = { busy: panel.busy(), rows: panel.render(16, idle) };
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, { busy: panel.busy(), rows: panel.render(16, idle) }]).toEqual([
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
    const panel = openTests({ runTest, showOutput: (title, text) => shown.push([title, text]) });

    press(panel, "o");
    for (let again = 0; again < 2; again++) {
      press(panel, CONFIRM);
      await vi.advanceTimersByTimeAsync(0);
      press(panel, "o");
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
    const panel = openTests({
      runTest,
      tell: (message) => told.push(message),
      tellAgent: toggle(true, (on) => saved.push(on)),
    });

    press(panel, CONFIRM);
    await vi.advanceTimersByTimeAsync(0);
    press(panel, "t");
    press(panel, CONFIRM);
    await vi.advanceTimersByTimeAsync(0);

    expect({ told, saved, title: panel.title(), badge: panel.badge() }).toEqual({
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
    const panel = openTests({ runTest, tell: (message) => told.push(message), runners: jestAndGo });
    press(panel, "a");

    panel.stop();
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
    const panel = openTests({ runTest, tell: (message) => told.push(message), runners: jestAndGo });
    press(panel, "a");
    const waiting = panel.render(16, idle);

    press(panel, "x");
    await vi.advanceTimersByTimeAsync(0);

    expect({ waiting, started, told, rows: panel.render(16, idle) }).toEqual({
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
    const panel = openTests({ runTest, runners: jestAndGo });
    press(panel, "a");
    panel.move(1);

    press(panel, "x");
    await vi.advanceTimersByTimeAsync(500);

    expect({ started, rows: panel.render(16, idle) }).toEqual({
      started: ["jest"],
      rows: ["✓ jest      0.1s", "· go"],
    });
  });

  it("says whether a move went anywhere", () => {
    const panel = openTests({ runners: jestAndGo });

    expect([panel.move(-1), panel.move(1), panel.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row", () => {
    const panel = openTests({ runners: jestAndGo });
    panel.move(1);

    panel.toTop();

    expect(panel.badge()).toBe("1/2 · tell agent on");
  });

  it("shows the chosen runner's last output when told to act on it", async () => {
    const shown: string[][] = [];
    const runTest = async (): Promise<Result> => ({ status: "pass", output: "2 passed\n", ms: 10 });
    const panel = openTests({ runTest, showOutput: (title, text) => shown.push([title, text]) });
    press(panel, CONFIRM);
    await vi.advanceTimersByTimeAsync(0);

    panel.actOnChosen();

    expect(shown).toEqual([["jest output", "2 passed\n"]]);
  });

  it("says to double click again for a runner with no output yet, then runs it on the next", () => {
    let starts = 0;
    const runTest = () => {
      starts++;
      return new Promise<Result>(() => {});
    };
    const panel = openTests({ runTest });

    panel.actOnChosen();
    const asked = { starts, rows: panel.render(40, idle) };
    panel.actOnChosen();

    expect([asked, { starts, rows: panel.render(40, idle) }]).toEqual([
      { starts: 0, rows: ["· jest", "Double click again to run"] },
      { starts: 1, rows: [`⠋ jest${" ".repeat(32)}0s`] },
    ]);
  });

  it("forgets it asked for a second double click once another row is chosen", () => {
    const panel = openTests({ runners: jestAndGo });
    panel.actOnChosen();

    panel.move(1);

    expect(panel.render(40, idle)).toEqual(["· jest", "· go"]);
  });

  it("chooses the row clicked", () => {
    const panel = openTests({ runners: jestAndGo });
    panel.render(40, idle);

    panel.chooseRow(1);

    expect(panel.badge()).toBe("2/2 · tell agent on");
  });

  it("goes to its last row", () => {
    const panel = openTests({ runners: jestAndGo });

    panel.toBottom();

    expect(panel.badge()).toBe("2/2 · tell agent on");
  });

  it("ignores a start for a runner that is already running", () => {
    let starts = 0;
    const runTest = () => {
      starts++;
      return new Promise<Result>(() => {});
    };
    const panel = openTests({ runTest });

    press(panel, CONFIRM);
    press(panel, CONFIRM);
    press(panel, CONFIRM);
    press(panel, "a");

    expect(starts).toBe(1);
  });

  it("stops a runner that is still going when it is stopped", () => {
    let signal: AbortSignal | undefined;
    const runTest = (_runner: unknown, given: AbortSignal) => {
      signal = given;
      return new Promise<Result>(() => {});
    };
    const panel = openTests({ runTest });
    press(panel, CONFIRM);

    panel.stop();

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
    const panel = openTests({ runTest, runners: jestAndGo });

    press(panel, "a");
    await vi.advanceTimersByTimeAsync(200);

    expect(events).toEqual(["start jest", "end jest", "start go", "end go"]);
  });

  it("adds a runner on n from its name, its command and its folder, and lists it", async () => {
    const kept: unknown[] = [];
    const panel = openTests({ ask: answering("lint", "npm run lint", "web"), keep: (list) => kept.push(list) });

    press(panel, "n");
    await vi.advanceTimersByTimeAsync(0);

    expect({ rows: panel.render(60, idle), kept }).toEqual({
      rows: ["· jest", "· lint"],
      kept: [
        [
          { name: "jest", command: ["npx", "jest"] },
          { name: "lint", command: ["npm", "run", "lint"], cwd: "web" },
        ],
      ],
    });
  });

  it("removes the chosen runner on d once that is confirmed, and leaves it when it is not", async () => {
    const afterD = async (confirmed: boolean) => {
      const panel = openTests({
        runners: jestAndGo,
        ask: { for: async () => undefined, whether: async () => confirmed },
      });
      press(panel, "d");
      await vi.advanceTimersByTimeAsync(0);
      return panel.render(60, idle);
    };

    expect([await afterD(true), await afterD(false)]).toEqual([["· go"], ["· jest", "· go"]]);
  });

  it("edits the chosen runner on e, each question filled in with what it has now", async () => {
    const filledIn: (string | undefined)[] = [];
    const answers = ["unit", "npx vitest run", ""];
    const kept: unknown[] = [];
    const panel = openTests({
      runners: [{ name: "jest", command: ["npx", "jest"], cwd: "web" }],
      keep: (list) => kept.push(list),
      ask: {
        for: async (_question, now) => {
          filledIn.push(now);
          return answers.shift();
        },
        whether: async () => true,
      },
    });

    press(panel, "e");
    await vi.advanceTimersByTimeAsync(0);

    expect({ filledIn, kept }).toEqual({
      filledIn: ["jest", "npx jest", "web"],
      kept: [[{ name: "unit", command: ["npx", "vitest", "run"] }]],
    });
  });

  it("says under the list why a new runner was refused, until the next move, and adds nothing when an answer is cancelled", async () => {
    const kept: unknown[] = [];
    const typed = (...answers: (string | undefined)[]) =>
      openTests({ ask: answering(...answers), keep: (list) => kept.push(list) });
    const refused = typed("jest", "npx vitest", "");
    const cancelled = typed("lint", undefined);

    press(refused, "n");
    press(cancelled, "n");
    await vi.advanceTimersByTimeAsync(0);
    const whenRefused = refused.render(60, idle).length;
    refused.move(1);

    expect({ whenRefused, afterAMove: refused.render(60, idle), cancelled: cancelled.render(60, idle), kept }).toEqual({
      whenRefused: 2,
      afterAMove: ["· jest"],
      cancelled: ["· jest"],
      kept: [],
    });
  });
});
