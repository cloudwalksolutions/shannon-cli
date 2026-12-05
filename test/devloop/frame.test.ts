import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { frame } from "../../cmd/agent/extensions/devloop/frame.ts";
import { spyFg, stubPaint } from "./doubles.ts";

describe("frame", () => {
  it("boxes the body under its title, every line exactly the width", () => {
    const lines = frame(stubPaint, "Runs · main", ["✓ ci", "a name far too long for this box"], 20);

    expect(lines.map(stripVTControlCharacters)).toEqual([
      "╭─ Runs · main ────╮",
      "│ ✓ ci             │",
      "│ a name far to... │",
      "╰──────────────────╯",
    ]);
    expect(lines.every((line) => visibleWidth(line) === 20)).toBe(true);
  });

  it("still draws a box when it is given almost no width", () => {
    expect([2, 3, 4, 5].map((width) => frame(stubPaint, "Runs", [], width).length)).toEqual([2, 2, 2, 2]);
  });

  it("draws its border in the accent color while focused", () => {
    const border = (focused: boolean) => frame(spyFg, "Runs", [], 20, focused).at(-1);

    expect([border(false), border(true)]).toEqual(["<border>╰──────────────────╯", "<accent>╰──────────────────╯"]);
  });
});
