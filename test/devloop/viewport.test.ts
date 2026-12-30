import { describe, expect, it } from "vitest";
import { Viewport } from "../../cmd/agent/extensions/devloop/viewport.ts";

const buildLines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`);

function showLines(count: number, rows = 3) {
  const viewport = new Viewport(() => rows);
  viewport.show(buildLines(count));
  const shownTexts = () => viewport.layout(20).shown.map(({ text }) => text);
  return { viewport, shownTexts };
}

describe("the part of long text that is shown", () => {
  it("follows the end of long text", () => {
    const { shownTexts } = showLines(10);

    expect(shownTexts()).toEqual(["line 8", "line 9", "line 10"]);
  });

  it("finds the line under a row, kept to the rows shown", () => {
    const { viewport, shownTexts } = showLines(10);
    shownTexts();

    expect([viewport.findLineAt(1), viewport.findLineAt(-4), viewport.findLineAt(40)]).toEqual([
      7, 7, 9,
    ]);
  });

  it("scrolls just enough to show a line", () => {
    const { viewport, shownTexts } = showLines(10);
    shownTexts();

    viewport.scrollToLine(2);
    const above = shownTexts();
    viewport.scrollToLine(5);

    expect({ above, below: shownTexts(), lastShown: viewport.findLastShownLine() }).toEqual({
      above: ["line 3", "line 4", "line 5"],
      below: ["line 4", "line 5", "line 6"],
      lastShown: 5,
    });
  });

  it("stops scrolling at both ends, staying where it was scrolled", () => {
    const { viewport, shownTexts } = showLines(10);
    shownTexts();

    viewport.scroll(-99);
    const atTop = shownTexts();
    viewport.scroll(2);
    viewport.show(Array.from({ length: 12 }, (_, i) => `line ${i + 1}`));

    expect({ atTop, held: shownTexts() }).toEqual({
      atTop: ["line 1", "line 2", "line 3"],
      held: ["line 3", "line 4", "line 5"],
    });
  });
});
