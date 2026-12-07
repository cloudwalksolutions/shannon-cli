import { describe, expect, it } from "vitest";
import { RowList } from "../../cmd/agent/extensions/devloop/row-list.ts";
import { idle, stubPaint } from "./doubles.ts";

const WORDS = { loading: "Loading…", empty: "Nothing here" };

function aList(...names: string[]) {
  const list = new RowList<string>(stubPaint, (name) => name);
  if (names.length) list.show({ items: names });
  return { list, drawn: () => list.renderEach(20, idle, WORDS, (name) => name) };
}

describe("RowList", () => {
  it("keeps the rows it listed, and the one chosen, when the next load fails, and says what failed", () => {
    const { list, drawn } = aList("first", "second");
    list.move(1);

    list.show({ error: "gh: timed out" });

    expect({ chosen: list.chosen(), failed: list.failure(), drawn: drawn() }).toEqual({
      chosen: "second",
      failed: "gh: timed out",
      drawn: ["first", "second"],
    });
  });

  it("sums itself up as failed while the rows it shows are from before a failed load", () => {
    const { list } = aList("first");
    const count = (names: string[]) => String(names.length);
    const before = list.summaryOf(count);

    list.show({ error: "gh: timed out" });

    expect([before, list.summaryOf(count)]).toEqual(["1", "!"]);
  });
});
