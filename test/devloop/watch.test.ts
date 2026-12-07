import { describe, expect, it } from "vitest";
import { Watch } from "../../cmd/agent/extensions/devloop/watch.ts";
import { run } from "./doubles.ts";

describe("Watch", () => {
  it("goes on while its run is running, and ends saying how the run ended or that it is no longer listed", () => {
    const watch = new Watch(run("ci", "running"), "main");
    const outcomeAmong = (...listed: ReturnType<typeof run>[]) => watch.outcomeAmong(listed);

    expect([
      outcomeAmong(run("lint"), run("ci", "running")),
      outcomeAmong(run("ci", "pass")),
      outcomeAmong(run("ci", "fail", "https://ci/1")),
      outcomeAmong(run("ci", "skipped")),
      outcomeAmong(run("lint")),
    ]).toEqual([
      undefined,
      { said: "Run ci passed on main", level: "info" },
      {
        said: "Run ci failed on main",
        level: "error",
        failure: "Pipeline run ci failed on main: https://ci/1",
      },
      { said: "Run ci was skipped on main", level: "info" },
      { said: "Stopped watching ci: it is no longer listed on main", level: "info" },
    ]);
  });

  it("reports a failed run without a page to read by its name and branch alone", () => {
    const watch = new Watch(run("ci", "running"), "main");

    expect(watch.outcomeAmong([run("ci", "fail")])?.failure).toBe("Pipeline run ci failed on main");
  });
});
