import { describe, expect, it } from "vitest";
import { TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { spyBg, stubPaint } from "./doubles.ts";

const idle = { focused: false, spin: 0, rows: 8 };

const runners = (...names: string[]) => names.map((name) => ({ name, command: [name] }));

describe("TestsPanel", () => {
  it("says how to add runners when the project has no runners file", () => {
    const panel = new TestsPanel(stubPaint);

    expect(panel.render(60, idle)).toEqual(["No test runners: add .pi/test-runners.json"]);
  });

  it("shows no rows when the runners file names no runner", () => {
    const panel = new TestsPanel(stubPaint, []);

    expect(panel.render(60, idle)).toEqual([]);
  });

  it("lists each runner with its status and how long its last run took, the time on the right", () => {
    const panel = new TestsPanel(stubPaint, runners("idle", "jest", "go", "lint"));

    panel.started("jest");
    panel.finished("go", { status: "pass", output: "", ms: 1500 });
    panel.finished("lint", { status: "fail", output: "", ms: 200 });

    expect(panel.render(16, idle)).toEqual(["· idle", "⠋ jest", "✓ go        1.5s", "✗ lint      0.2s"]);
  });

  it("chooses a runner with move, showing the choice while focused", () => {
    const panel = new TestsPanel(spyBg, runners("jest", "go"));

    panel.move(1);

    expect({ chosen: panel.chosen()?.name, lines: panel.render(20, { ...idle, focused: true }) }).toEqual({
      chosen: "go",
      lines: ["· jest", "[· go]"],
    });
  });

  it("spins the icon of a running runner", () => {
    const panel = new TestsPanel(stubPaint, runners("jest"));
    panel.started("jest");

    expect(panel.render(20, { ...idle, spin: 1 })).toEqual(["⠙ jest"]);
  });

  it("keeps a runner's last result while it runs again", () => {
    const panel = new TestsPanel(stubPaint, runners("jest"));
    const failed = { status: "fail" as const, output: "expected 2 to be 3", ms: 200 };
    panel.finished("jest", failed);

    panel.started("jest");

    expect({ last: panel.lastResult("jest"), lines: panel.render(20, idle) }).toEqual({
      last: failed,
      lines: ["⠋ jest"],
    });
  });
});
