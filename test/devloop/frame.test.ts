import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { frame } from "../../cmd/agent/extensions/devloop/frame.ts";
import { stubPaint, taggedFg } from "./doubles.ts";

describe("frame", () => {
  it("boxes the body under its title, every line exactly the width", () => {
    const lines = frame(stubPaint, { title: "Runs · main" }, ["✓ ci", "a name far too long for this box"], 20);

    expect(lines.map(stripVTControlCharacters)).toEqual([
      "╭─ Runs · main ────╮",
      "│ ✓ ci             │",
      "│ a name far too … │",
      "╰──────────────────╯",
    ]);
    expect(lines.every((line) => visibleWidth(line) === 20)).toBe(true);
  });

  it("keeps its badge whole on the right of the title, cutting the title short before it", () => {
    const [top] = frame(stubPaint, { title: "Runs · feature/a-long-branch", badge: "3/20 · tell agent" }, [], 40);

    expect(stripVTControlCharacters(top)).toBe("╭─ Runs · featur… ─ 3/20 · tell agent ─╮");
  });

  it("writes its footer into the bottom border, cut to the width", () => {
    const bottom = (width: number) =>
      stripVTControlCharacters(
        frame(stubPaint, { title: "Runs", footer: "w watch · t tell agent" }, [], width).at(-1) ?? "",
      );

    expect([bottom(30), bottom(20)]).toEqual(["╰─ w watch · t tell agent ───╯", "╰─ w watch · t te… ╯"]);
  });

  it("still draws a box when it is given almost no width", () => {
    expect([2, 3, 4, 5].map((width) => frame(stubPaint, { title: "Runs" }, [], width).length)).toEqual([2, 2, 2, 2]);
  });

  it("draws its border in the accent color while focused", () => {
    const border = (focused: boolean) => frame(taggedFg, { title: "Runs", focused }, [], 20).at(-1);

    expect([border(false), border(true)]).toEqual(["<border>╰──────────────────╯", "<accent>╰──────────────────╯"]);
  });
});
