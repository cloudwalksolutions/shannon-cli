import { describe, expect, it } from "vitest";
import type { RunnerState } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { spyBg, stubPaint } from "./doubles.ts";

const idle = { focused: false, spin: 0, rows: 8 };

const waiting: RunnerState = { queued: false };

function stubRunners(states?: Record<string, Partial<RunnerState>>) {
  return {
    all: states && Object.keys(states).map((name) => ({ name, command: [name] })),
    stateOf: (name: string) => ({ ...waiting, ...states?.[name] }),
  };
}

describe("TestsPanel", () => {
  it("says how to add runners when the project has no runners file", () => {
    const panel = new TestsPanel(stubPaint, stubRunners());

    expect(panel.render(60, idle)).toEqual(["No test runners: add .pi/test-runners.json"]);
  });

  it("shows no rows when the runners file names no runner", () => {
    const panel = new TestsPanel(stubPaint, stubRunners({}));

    expect(panel.render(60, idle)).toEqual([]);
  });

  it("lists each runner with its status and how long its last run took, the time on the right", () => {
    const now = 1000;
    const runners = stubRunners({
      idle: {},
      jest: { startedAt: now },
      go: { last: { status: "pass", output: "", ms: 1500 } },
      lint: { last: { status: "fail", output: "", ms: 200 } },
    });
    const panel = new TestsPanel(stubPaint, runners, () => now);

    expect(panel.render(16, idle)).toEqual(["· idle", "⠋ jest        0s", "✓ go        1.5s", "✗ lint      0.2s"]);
  });

  it("shows how long a runner has been running, and which runners wait their turn", () => {
    const runners = stubRunners({ jest: { startedAt: 1000 }, go: { queued: true } });
    const panel = new TestsPanel(stubPaint, runners, () => 66_000);

    expect(panel.render(16, idle)).toEqual(["⠋ jest       65s", "· go      queued"]);
  });

  it("chooses a runner with move, showing the choice while focused", () => {
    const panel = new TestsPanel(spyBg, stubRunners({ jest: {}, go: {} }));

    panel.move(1);

    expect({ chosen: panel.chosen()?.name, lines: panel.render(20, { ...idle, focused: true }) }).toEqual({
      chosen: "go",
      lines: ["· jest", "[· go]"],
    });
  });

  it("spins the icon of a running runner, also one that has an earlier result", () => {
    const earlier = { status: "fail" as const, output: "", ms: 200 };
    const panel = new TestsPanel(stubPaint, stubRunners({ jest: { startedAt: 0, last: earlier } }), () => 0);

    expect(panel.render(20, { ...idle, spin: 1 })).toEqual(["⠙ jest            0s"]);
  });
});
