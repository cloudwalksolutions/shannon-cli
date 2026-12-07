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
  it("moves the choice row by row, saying whether it went anywhere, and stops at the first and last", () => {
    const { list } = aList("first", "second");

    expect({ moved: [list.move(-1), list.move(1), list.move(1)], chosen: list.chosen() }).toEqual({
      moved: [false, true, false],
      chosen: "second",
    });
  });

  it("goes to its last row and back to its first, saying where it is among its rows", () => {
    const { list } = aList("first", "second", "third");

    list.toBottom();
    const atTheBottom = list.position();
    list.toTop();

    expect([atTheBottom, list.position()]).toEqual(["3/3", "1/3"]);
  });

  it("chooses the row clicked among those on screen, also once it has scrolled, and says when no row is there", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    list.show({ items: ["a", "b", "c", "d"] });
    const twoRows = { ...idle, rows: 2 };
    list.toBottom();
    list.renderEach(20, twoRows, WORDS, (name) => name);

    const onARow = list.chooseRow(0);
    const chosen = list.chosen();
    const pastTheLast = list.chooseRow(5);

    expect({ onARow, chosen, pastTheLast, still: list.chosen() }).toEqual({
      onARow: true,
      chosen: "c",
      pastTheLast: false,
      still: "c",
    });
  });

  it("shows every row that fits once a list it had scrolled down comes back shorter", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    const fourRows = { ...idle, rows: 4 };
    list.show({ items: ["a", "b", "c", "d", "e", "f", "g", "h"] });
    list.toBottom();
    list.renderEach(20, fourRows, WORDS, (name) => name);

    list.show({ items: ["a", "b", "c"] });

    expect(list.renderEach(20, fourRows, WORDS, (name) => name)).toEqual(["a", "b", "c"]);
  });

  it("says nothing of where it is while it has no rows", () => {
    expect(aList().list.position()).toBe("");
  });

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

  it("drops the rows it listed when the load that failed was of something else, showing only what failed", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    list.show({ of: "main", items: ["first", "second"] });

    list.show({ of: "feature", error: "gh: timed out" });

    expect({ chosen: list.chosen(), drawn: list.renderEach(20, idle, WORDS, (name) => name) }).toEqual({
      chosen: undefined,
      drawn: ["gh: timed out"],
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
