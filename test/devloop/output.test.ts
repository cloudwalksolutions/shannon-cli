import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { MOVE_KEYS } from "../../cmd/agent/extensions/devloop/key.ts";
import { OutputView, showOutput } from "../../cmd/agent/extensions/devloop/output.ts";
import { fakeUi, literalKeybindings, stubPaint } from "./doubles.ts";

describe("showOutput", () => {
  it("keeps the newest output on screen in a short terminal", () => {
    const ui = fakeUi({ rows: 20 });
    const output = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");

    showOutput(ui, "jest output", output);

    const shown = ui.opened[0].component.render(30).map(stripVTControlCharacters);
    expect({ height: shown.length, newest: shown.at(-2) }).toEqual({
      height: 16,
      newest: "│ line 100                   │",
    });
  });

  it("shows new text when it is given some, drawing again, and says when it is closed", () => {
    const ui = fakeUi();
    let closes = 0;

    const output = showOutput(ui, "ci logs", "Loading logs…", () => closes++);
    output.setText("build ok");
    const { component } = ui.opened[0];
    const shown = stripVTControlCharacters(component.render(30)[1]);
    component.handleInput("tui.select.cancel");

    expect({ shown, drawn: ui.renders.count, closes }).toEqual({
      shown: "│ build ok                   │",
      drawn: 1,
      closes: 1,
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
        "╭─ jest output ────── 1-2/2 ─╮",
        "│ FAIL fail.test.js          │",
        "│ expected 2 to be 3         │",
        "╰─ j/k scroll · esc close ───╯",
      ],
      over: { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: "80%" } },
      closed: true,
    });
  });
});

const buildLines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n");

function openView(text: string, rows = 30) {
  const view = new OutputView(
    stubPaint,
    literalKeybindings,
    "jest output",
    text,
    () => rows,
    () => {},
  );
  const readBody = (width = 20) =>
    view
      .render(width)
      .slice(1, -1)
      .map((line) => stripVTControlCharacters(line).slice(2, -2).trimEnd());
  return { view, readBody };
}

describe("OutputView", () => {
  it("shows only the visible text of each line, so output cannot steer the terminal", () => {
    const { readBody } = openView("\x1b[2Jwiped\n50%\r100%\n\x1b[32mok\x1b[0m\r\n");

    expect(readBody()).toEqual(["wiped", "50% 100%", "ok"]);
  });

  it("keeps the colours a line was printed in, ending each row back at plain, and still drops what would steer the terminal", () => {
    const { view } = openView("\x1b[2J\x1b[1;31mFAIL\x1b[0m login\x1b[2J\nplain\n");

    const rows = view.render(20).slice(1, -1);

    expect(rows).toEqual(["│ \x1b[1;31mFAIL\x1b[0m login\x1b[0m       │", "│ plain            │"]);
  });

  it("carries a colour over to the rows a long line wraps onto, each row ending back at plain", () => {
    const { view } = openView("\x1b[31mexpected the login page to show\x1b[0m");

    const rows = view.render(20).slice(1, -1);

    expect(rows).toEqual([
      "│ \x1b[31mexpected the\x1b[0m     │",
      "│ \x1b[31mlogin page to\x1b[0m    │",
      "│ \x1b[31mshow\x1b[0m             │",
    ]);
  });

  it("says so when there is no output", () => {
    const { readBody } = openView("\n");

    expect(readBody()).toEqual(["No output"]);
  });

  it("wraps a line too long for the width instead of cutting it", () => {
    const { readBody } = openView("expected the login page to show the user's name");

    expect(readBody()).toEqual(["expected the", "login page to", "show the user's", "name"]);
  });

  it("moves a page at a time with page up and page down, and to either end with home and end", () => {
    const { view, readBody } = openView(buildLines(100));
    readBody();
    const firstShownAfter = (key: string) => {
      view.handleInput(key);
      return readBody()[0];
    };

    expect(["\x1b[5~", "\x1b[H", "\x1b[6~", "\x1b[F"].map(firstShownAfter)).toEqual([
      "line 41",
      "line 1",
      "line 31",
      "line 71",
    ]);
  });

  it("scrolls with the mouse wheel, keeping the wheel from the transcript behind it", () => {
    const { view, readBody } = openView(buildLines(100));
    readBody();

    const wheel = view.handleMouse({ type: "wheel", wheelDelta: -3 });
    const click = view.handleMouse({ type: "press" });

    expect({ wheel, click, first: readBody()[0] }).toEqual({
      wheel: { handled: true },
      click: undefined,
      first: "line 68",
    });
  });

  it("says which lines of how many are on screen, and how to scroll and close", () => {
    const { view } = openView(buildLines(100));
    const edges = () => {
      const shown = view.render(46).map(stripVTControlCharacters);
      return [shown[0], shown.at(-1)];
    };

    const atEnd = edges();
    view.handleInput("\x1b[H");

    expect([atEnd, edges()]).toEqual([
      ["╭─ jest output ───────────────── 71-100/100 ─╮", "╰─ j/k scroll · esc close ───────────────────╯"],
      ["╭─ jest output ─────────────────── 1-30/100 ─╮", "╰─ j/k scroll · esc close ───────────────────╯"],
    ]);
  });

  it("takes new text, staying at the end, or where it was once scrolled up", () => {
    const { view, readBody } = openView(buildLines(50));
    const firstShown = () => readBody()[0];
    const atStart = firstShown();

    view.setText(buildLines(60));
    const followed = firstShown();
    view.handleInput(MOVE_KEYS.rowAbove);
    view.setText(buildLines(70));

    expect({ atStart, followed, held: firstShown() }).toEqual({
      atStart: "line 21",
      followed: "line 31",
      held: "line 30",
    });
  });

  it("starts at the end of a long output, scrolling up with k and down with j", () => {
    const { view, readBody } = openView(buildLines(50));

    const atEnd = readBody();
    view.handleInput(MOVE_KEYS.rowAbove);
    view.handleInput(MOVE_KEYS.rowAbove);
    const scrolledUp = readBody();
    view.handleInput(MOVE_KEYS.rowBelow);

    expect({
      atEnd: [atEnd.length, atEnd[0], atEnd.at(-1)],
      scrolledUp: [scrolledUp[0], scrolledUp.at(-1)],
      back: readBody().at(-1),
    }).toEqual({
      atEnd: [30, "line 21", "line 50"],
      scrolledUp: ["line 19", "line 48"],
      back: "line 49",
    });
  });
});
