import { describe, expect, it } from "vitest";
import { describeFailure } from "../../cmd/agent/extensions/devloop/tell-agent.ts";

describe("describeFailure", () => {
  it("names the failed runner and its command, with the last 40 lines it printed", () => {
    const output = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");

    const message = describeFailure({ name: "jest", command: ["npx", "jest", "fail.test.js"] }, output);

    expect(message.split("\n")).toEqual([
      "Test runner jest failed: npx jest fail.test.js",
      "",
      ...Array.from({ length: 40 }, (_, i) => `line ${i + 11}`),
    ]);
  });
});
