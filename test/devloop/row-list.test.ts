import { describe, expect, it } from "vitest";
import { RowList } from "../../cmd/agent/extensions/devloop/row-list.ts";
import { idle, stubPaint } from "./doubles.ts";

const MESSAGES = { loading: "Loading…", empty: "Nothing here" };

function buildList(...names: string[]) {
  const list = new RowList<string>(stubPaint, (name) => name);
  if (names.length) list.show({ items: names });
  return { list, renderRows: () => list.renderRows(20, idle, MESSAGES, (name) => name) };
}

describe("a list of rows with one chosen", () => {
  it("moves the choice row by row, saying whether it went anywhere, and stops at the first and last", () => {
    const { list } = buildList("first", "second");

    expect({ moved: [list.move(-1), list.move(1), list.move(1)], chosen: list.chosen() }).toEqual({
      moved: [false, true, false],
      chosen: "second",
    });
  });

  it("goes to its last row and back to its first, saying where it is among its rows", () => {
    const { list } = buildList("first", "second", "third");

    list.moveToBottom();
    const atTheBottom = list.position();
    list.moveToTop();

    expect([atTheBottom, list.position()]).toEqual(["3/3", "1/3"]);
  });

  it("chooses the row clicked among those on screen, also once it has scrolled, and says when no row is there", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    list.show({ items: ["a", "b", "c", "d"] });
    const twoRows = { ...idle, rows: 2 };
    list.moveToBottom();
    list.renderRows(20, twoRows, MESSAGES, (name) => name);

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
    list.moveToBottom();
    list.renderRows(20, fourRows, MESSAGES, (name) => name);

    list.show({ items: ["a", "b", "c"] });

    expect(list.renderRows(20, fourRows, MESSAGES, (name) => name)).toEqual(["a", "b", "c"]);
  });

  it("says what it is told under its rows, in place of the last one that fits, until the next move", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    const threeRows = { ...idle, rows: 3 };
    list.show({ items: ["a", "b", "c"] });

    list.setNote("Stop jest first");
    const said = list.renderRows(20, threeRows, MESSAGES, (name) => name);
    list.move(1);

    expect([said, list.renderRows(20, threeRows, MESSAGES, (name) => name)]).toEqual([
      ["a", "b", "Stop jest first"],
      ["a", "b", "c"],
    ]);
  });

  it("says a load's failure under the rows it kept, and a hint it is given when there is nothing else to say", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    const twoRows = { ...idle, rows: 2 };
    list.show({ items: ["a", "b"] });
    const hinted = list.renderRows(20, twoRows, MESSAGES, (name) => name, "npx jest");

    list.show({ error: "gh: timed out" });

    expect([hinted, list.renderRows(20, twoRows, MESSAGES, (name) => name, "npx jest")]).toEqual([
      ["a", "npx jest"],
      ["a", "gh: timed out"],
    ]);
  });

  it("says nothing of where it is while it has no rows", () => {
    expect(buildList().list.position()).toBe("");
  });

  it("keeps the rows it listed, and the one chosen, when the next load fails, and says what failed", () => {
    const { list, renderRows } = buildList("first", "second");
    list.move(1);

    list.show({ error: "gh: timed out" });

    expect({ chosen: list.chosen(), drawn: renderRows() }).toEqual({
      chosen: "second",
      drawn: ["first", "second", "gh: timed out"],
    });
  });

  it("drops the rows it listed when the load that failed was of something else, showing only what failed", () => {
    const list = new RowList<string>(stubPaint, (name) => name);
    list.show({ source: "main", items: ["first", "second"] });

    list.show({ source: "feature", error: "gh: timed out" });

    expect({
      chosen: list.chosen(),
      drawn: list.renderRows(20, idle, MESSAGES, (name) => name),
    }).toEqual({
      chosen: undefined,
      drawn: ["gh: timed out"],
    });
  });

  it("sums itself up as failed while the rows it shows are from before a failed load", () => {
    const { list } = buildList("first");
    const count = (names: string[]) => String(names.length);
    const before = list.summarize(count);

    list.show({ error: "gh: timed out" });

    expect([before, list.summarize(count)]).toEqual(["1", "!"]);
  });
});
