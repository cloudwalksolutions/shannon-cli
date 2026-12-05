import { describe, expect, it } from "vitest";
import { describeRunFailure, describeTestFailure } from "../../cmd/agent/extensions/devloop/tell-agent.ts";

describe("describeRunFailure", () => {
  it("names the failed run, its branch and where to read it", () => {
    const run = { id: "7", name: "ci", url: "https://example.com/runs/7", status: "fail" as const };

    expect(describeRunFailure(run, "feature")).toBe("Pipeline run ci failed on feature: https://example.com/runs/7");
  });

  it("names only the run and its branch when the run has no page to read", () => {
    const run = { id: "7", name: "ci", url: "", status: "fail" as const };

    expect(describeRunFailure(run, "feature")).toBe("Pipeline run ci failed on feature");
  });
});

describe("describeTestFailure", () => {
  it("names the failed runner and its command, with the last 40 lines it printed", () => {
    const output = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");

    const message = describeTestFailure({ name: "jest", command: ["npx", "jest", "fail.test.js"] }, output);

    expect(message.split("\n")).toEqual([
      "Test runner jest failed: npx jest fail.test.js",
      "",
      ...Array.from({ length: 40 }, (_, i) => `line ${i + 11}`),
    ]);
  });
});
