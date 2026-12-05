import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { OutputView } from "../../cmd/agent/extensions/devloop/output.ts";
import { keybindings, plain } from "./doubles.ts";

describe("OutputView", () => {
  it("shows only the visible text of each line, so output cannot steer the terminal", () => {
    const view = new OutputView(
      plain,
      keybindings,
      "jest output",
      "\x1b[2Jwiped\n50%\r100%\n\x1b[32mok\x1b[0m\r\n",
      () => 30,
      () => {},
    );

    expect(view.render(20).slice(1, -1)).toEqual([
      "│ wiped            │",
      "│ 50% 100%         │",
      "│ ok               │",
    ]);
  });

  it("starts at the end of a long output, scrolling up with k and down with j", () => {
    const text = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
    const view = new OutputView(
      plain,
      keybindings,
      "jest output",
      text,
      () => 30,
      () => {},
    );
    const body = () =>
      view
        .render(20)
        .slice(1, -1)
        .map((line) => stripVTControlCharacters(line).slice(2, -2).trim());

    const atEnd = body();
    view.handleInput("k");
    view.handleInput("k");
    const scrolledUp = body();
    view.handleInput("j");

    expect({
      atEnd: [atEnd.length, atEnd[0], atEnd.at(-1)],
      scrolledUp: [scrolledUp[0], scrolledUp.at(-1)],
      back: body().at(-1),
    }).toEqual({
      atEnd: [30, "line 21", "line 50"],
      scrolledUp: ["line 19", "line 48"],
      back: "line 49",
    });
  });
});
