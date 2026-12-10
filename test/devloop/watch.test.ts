import { describe, expect, it } from "vitest";
import { Watch } from "../../cmd/agent/extensions/devloop/watch.ts";
import { run } from "./doubles.ts";

describe("Watch", () => {
  it("goes on while its run is running, and ends saying how the run ended, with a report naming the run, or that it is no longer listed", () => {
    const watch = new Watch(run("ci", "running"), "main");
    const findOutcome = (...listed: ReturnType<typeof run>[]) => watch.findOutcome(listed);

    expect([
      findOutcome(run("lint"), run("ci", "running")),
      findOutcome(run("ci", "pass", "https://ci/1")),
      findOutcome(run("ci", "fail", "https://ci/1")),
      findOutcome(run("ci", "skipped", "https://ci/1")),
      findOutcome(run("lint")),
    ]).toEqual([
      undefined,
      {
        message: "Run ci passed on main",
        level: "info",
        runId: "ci",
        report: "Pipeline run ci passed on main: https://ci/1",
      },
      {
        message: "Run ci failed on main",
        level: "error",
        runId: "ci",
        report: "Pipeline run ci failed on main: https://ci/1",
      },
      {
        message: "Run ci was skipped on main",
        level: "info",
        runId: "ci",
        report: "Pipeline run ci was skipped on main: https://ci/1",
      },
      { message: "Stopped watching ci: it is no longer listed on main", level: "info" },
    ]);
  });

  it("reports a run without a page to read by its name and branch alone", () => {
    const watch = new Watch(run("ci", "running"), "main");

    expect(watch.findOutcome([run("ci", "fail")])?.report).toBe("Pipeline run ci failed on main");
  });
});
