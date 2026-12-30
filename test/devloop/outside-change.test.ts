import { describe, expect, it } from "vitest";
import { OutsideChange } from "../../cmd/agent/extensions/devloop/outside-change.ts";

function buildChange(failure?: string) {
  const made: string[] = [];
  const change = new OutsideChange("Rename PR #9 on GitHub?", async () => {
    made.push("renamed");
    return failure;
  });
  return { change, made };
}

describe("a change made outside the project", () => {
  it("makes nothing when it is declined", async () => {
    const { change, made } = buildChange();

    const outcome = await change.makeOnceConfirmed({ confirm: async () => false });

    expect({ outcome, made }).toEqual({ outcome: { kind: "declined" }, made: [] });
  });

  it("says why when it fails", async () => {
    const { change } = buildChange("gh: not logged in");

    expect(await change.makeOnceConfirmed({ confirm: async () => true })).toEqual({
      kind: "failed",
      reason: "gh: not logged in",
    });
  });

  it("asks its question, then makes the change", async () => {
    const asked: string[] = [];
    const { change, made } = buildChange();

    const outcome = await change.makeOnceConfirmed({
      confirm: async (question) => Boolean(asked.push(question)),
    });

    expect({ asked, made, outcome }).toEqual({
      asked: ["Rename PR #9 on GitHub?"],
      made: ["renamed"],
      outcome: { kind: "made" },
    });
  });
});
