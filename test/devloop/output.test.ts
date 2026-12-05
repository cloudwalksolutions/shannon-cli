import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { OutputView, showOutput } from "../../cmd/agent/extensions/devloop/output.ts";
import { fakeUi, mockKeybindings, stubPaint } from "./doubles.ts";

describe("showOutput", () => {
  it("keeps the newest output on screen in a short terminal", () => {
    const ui = fakeUi(undefined, 20);
    const output = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");

    showOutput(ui, "jest output", output);

    const shown = ui.opened[0].component.render(30).map(stripVTControlCharacters);
    expect({ height: shown.length, newest: shown.at(-2) }).toEqual({
      height: 16,
      newest: "│ line 100                   │",
    });
  });

  it("shows the output over the middle of the session, until escape", () => {
    const ui = fakeUi();

    showOutput(ui, "jest output", "FAIL fail.test.js\nexpected 2 to be 3\n");
    const [output] = ui.opened;
    const shown = output.component.render(30).map(stripVTControlCharacters);
    output.component.handleInput("tui.select.cancel");

    expect({ shown, over: output.options, closed: output.closed }).toEqual({
      shown: [
        "╭─ jest output ──────────────╮",
        "│ FAIL fail.test.js          │",
        "│ expected 2 to be 3         │",
        "╰────────────────────────────╯",
      ],
      over: { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: "80%" } },
      closed: true,
    });
  });
});

describe("OutputView", () => {
  it("shows only the visible text of each line, so output cannot steer the terminal", () => {
    const view = new OutputView(
      stubPaint,
      mockKeybindings,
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
      stubPaint,
      mockKeybindings,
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
