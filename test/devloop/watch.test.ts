import { describe, expect, it } from "vitest";
import { Watch } from "../../cmd/agent/extensions/devloop/watch.ts";
import { run } from "./doubles.ts";

describe("Watch", () => {
  it("goes on while its run is running, and ends saying how the run ended or that it is no longer listed", () => {
    const watch = new Watch(run("ci", "running"), "main");
    const findOutcome = (...listed: ReturnType<typeof run>[]) => watch.findOutcome(listed);

    expect([
      findOutcome(run("lint"), run("ci", "running")),
      findOutcome(run("ci", "pass")),
      findOutcome(run("ci", "fail", "https://ci/1")),
      findOutcome(run("ci", "skipped")),
      findOutcome(run("lint")),
    ]).toEqual([
      undefined,
      { message: "Run ci passed on main", level: "info" },
      {
        message: "Run ci failed on main",
        level: "error",
        failure: "Pipeline run ci failed on main: https://ci/1",
      },
      { message: "Run ci was skipped on main", level: "info" },
      { message: "Stopped watching ci: it is no longer listed on main", level: "info" },
    ]);
  });

  it("reports a failed run without a page to read by its name and branch alone", () => {
    const watch = new Watch(run("ci", "running"), "main");

    expect(watch.findOutcome([run("ci", "fail")])?.failure).toBe("Pipeline run ci failed on main");
  });
});
