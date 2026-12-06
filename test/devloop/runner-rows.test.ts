import { describe, expect, it } from "vitest";
import { RunnerRows } from "../../cmd/agent/extensions/devloop/runner-rows.ts";
import type { RunnerStatus } from "../../cmd/agent/extensions/devloop/test-runner.ts";
import { bracketedBg, idle, stubPaint } from "./doubles.ts";

type Given = { status?: RunnerStatus; elapsed?: number; queued?: boolean; lastTook?: number };

const stubRunner = (name: string, { status = "idle", elapsed, queued = false, lastTook }: Given = {}) => ({
  name,
  status,
  elapsed: () => elapsed,
  isQueued: queued,
  last: lastTook === undefined ? undefined : { status: "pass" as const, output: "", ms: lastTook },
});

const rowsOf = (...all: ReturnType<typeof stubRunner>[]) => new RunnerRows(stubPaint, { all });

describe("RunnerRows", () => {
  it("says how to add runners when the project has no runners file", () => {
    const rows = new RunnerRows(stubPaint, { all: undefined });

    expect(rows.render(60, idle)).toEqual(["No test runners: add .pi/test-runners.json"]);
  });

  it("shows no rows when the runners file names no runner", () => {
    expect(rowsOf().render(60, idle)).toEqual([]);
  });

  it("lists each runner with its status and how long its last run took, the time on the right", () => {
    const rows = rowsOf(
      stubRunner("idle"),
      stubRunner("jest", { status: "running", elapsed: 0 }),
      stubRunner("go", { status: "pass", lastTook: 1500 }),
      stubRunner("lint", { status: "fail", lastTook: 200 }),
    );

    expect(rows.render(16, idle)).toEqual(["· idle", "⠋ jest        0s", "✓ go        1.5s", "✗ lint      0.2s"]);
  });

  it("marks a stopped runner as neither passed nor failed, with how long it ran", () => {
    const rows = rowsOf(stubRunner("jest", { status: "stopped", lastTook: 300 }));

    expect(rows.render(16, idle)).toEqual(["■ jest      0.3s"]);
  });

  it("shows how long a runner has been running, and which runners wait their turn", () => {
    const rows = rowsOf(stubRunner("jest", { status: "running", elapsed: 65_000 }), stubRunner("go", { queued: true }));

    expect(rows.render(16, idle)).toEqual(["⠋ jest       65s", "· go      queued"]);
  });

  it("chooses a runner with move, showing the choice while focused", () => {
    const rows = new RunnerRows(bracketedBg, { all: [stubRunner("jest"), stubRunner("go")] });

    rows.move(1);

    expect({ chosen: rows.chosen()?.name, lines: rows.render(20, { ...idle, focused: true }) }).toEqual({
      chosen: "go",
      lines: ["· jest", "[· go]"],
    });
  });

  it("spins the icon of a running runner, also one that has an earlier result", () => {
    const rows = rowsOf(stubRunner("jest", { status: "running", elapsed: 0, lastTook: 200 }));

    expect(rows.render(20, { ...idle, spin: 1 })).toEqual(["⠙ jest            0s"]);
  });
});
