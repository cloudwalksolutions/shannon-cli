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

describe("OutsideChange", () => {
  it("makes nothing when it is declined", async () => {
    const { change, made } = buildChange();

    const said = await change.makeOnceConfirmed({ confirm: async () => false });

    expect({ said, made }).toEqual({ said: undefined, made: [] });
  });

  it("says why when it fails", async () => {
    const { change } = buildChange("gh: not logged in");

    expect(await change.makeOnceConfirmed({ confirm: async () => true })).toBe("gh: not logged in");
  });

  it("asks its question, then makes the change", async () => {
    const asked: string[] = [];
    const { change, made } = buildChange();

    await change.makeOnceConfirmed({ confirm: async (question) => Boolean(asked.push(question)) });

    expect({ asked, made }).toEqual({ asked: ["Rename PR #9 on GitHub?"], made: ["renamed"] });
  });
});
