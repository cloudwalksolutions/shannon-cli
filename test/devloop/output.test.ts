import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { MOVE_KEYS } from "../../cmd/agent/extensions/devloop/key.ts";
import { OUTPUT_KEYS, OutputView, showOutput } from "../../cmd/agent/extensions/devloop/output.ts";
import { bracketedBg, fakeUi, literalKeybindings, stubPaint } from "./doubles.ts";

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

  it("tells the agent what it shows", () => {
    const ui = fakeUi();
    const told: string[] = [];

    showOutput(ui, "jest output", "FAIL fail.test.js", undefined, (report) => told.push(report));
    ui.opened[0].component.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output:\nFAIL fail.test.js"]);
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

function openView(text: string, rows = 30, paint = stubPaint) {
  const told: string[] = [];
  const closes = { count: 0 };
  const view = new OutputView(paint, literalKeybindings, {
    title: "jest output",
    text,
    countRows: () => rows,
    close: () => closes.count++,
    tell: (report) => told.push(report),
  });
  const readBody = (width = 20) =>
    view
      .render(width)
      .slice(1, -1)
      .map((line) => stripVTControlCharacters(line).slice(2, -2).trimEnd());
  return { view, readBody, told, closes };
}

describe("OutputView", () => {
  it("tells the agent nothing when there is no output", () => {
    const { view, told } = openView("\n");

    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual([]);
  });

  it("highlights up from the last line shown, telling the agent only those lines, numbered", () => {
    const { view, told } = openView(buildLines(5));

    view.handleInput(OUTPUT_KEYS.highlight);
    view.handleInput(MOVE_KEYS.rowAbove);
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output, lines 4–5:\nline 4\nline 5"]);
  });

  it("stops a highlight at the first line, however far it is pushed up", () => {
    const { view, told } = openView(buildLines(2));

    view.handleInput(OUTPUT_KEYS.highlight);
    for (let press = 0; press < 4; press++) view.handleInput(MOVE_KEYS.rowAbove);
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output, lines 1–2:\nline 1\nline 2"]);
  });

  it("pulls a highlight back down, stopping at the last line", () => {
    const { view, told } = openView(buildLines(3));

    view.handleInput(OUTPUT_KEYS.highlight);
    view.handleInput(MOVE_KEYS.rowAbove);
    for (let press = 0; press < 4; press++) view.handleInput(MOVE_KEYS.rowBelow);
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output, line 3:\nline 3"]);
  });

  it("highlights nothing in a view that cannot tell the agent", () => {
    const view = new OutputView(bracketedBg, literalKeybindings, {
      title: "keys",
      text: "j down",
      countRows: () => 30,
      close: () => {},
    });

    view.handleInput(OUTPUT_KEYS.highlight);

    expect(stripVTControlCharacters(view.render(20)[1])).toEqual("│ j down           │");
  });

  it("marks the highlighted lines, every row a wrapped line takes", () => {
    const { view, readBody } = openView("short\nexpected the login page to show", 30, bracketedBg);

    view.handleInput(OUTPUT_KEYS.highlight);

    expect(readBody()).toEqual(["short", "[expected the]", "[login page to]", "[show]"]);
  });

  it("scrolls to keep the moving end of a highlight on screen", () => {
    const { view, readBody } = openView(buildLines(50));
    readBody();

    view.handleInput(OUTPUT_KEYS.highlight);
    for (let press = 0; press < 35; press++) view.handleInput(MOVE_KEYS.rowAbove);
    const pushedUp = readBody()[0];
    for (let press = 0; press < 35; press++) view.handleInput(MOVE_KEYS.rowBelow);

    expect({ pushedUp, pulledDown: readBody().at(-1) }).toEqual({ pushedUp: "line 15", pulledDown: "line 50" });
  });

  it("drops a highlight on a click that drags nothing", () => {
    const { view, readBody, told } = openView(buildLines(3));
    readBody();
    view.handleInput(OUTPUT_KEYS.highlight);

    view.handleMouse({ type: "press", button: "left", y: 2 });
    view.handleMouse({ type: "release", button: "left", y: 2 });
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output:\nline 1\nline 2\nline 3"]);
  });

  it("keeps a drag that leaves the box to the lines on screen", () => {
    const { view, readBody, told } = openView(buildLines(40));
    readBody();

    view.handleMouse({ type: "press", button: "left", y: 2 });
    view.handleMouse({ type: "drag", button: "left", y: -5 });
    view.handleMouse({ type: "release", button: "left", y: -5 });
    view.handleInput(OUTPUT_KEYS.tellAgent);
    view.handleInput("tui.select.cancel");
    view.handleMouse({ type: "press", button: "left", y: 29 });
    view.handleMouse({ type: "drag", button: "left", y: 99 });
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told.map((report) => report.split("\n")[0])).toEqual([
      "jest output, lines 11–12:",
      "jest output, lines 39–40:",
    ]);
  });

  it("highlights the lines dragged over with the mouse", () => {
    const { view, readBody, told } = openView(buildLines(5));
    readBody();

    view.handleMouse({ type: "press", button: "left", y: 2 });
    view.handleMouse({ type: "drag", button: "left", y: 4 });
    view.handleMouse({ type: "release", button: "left", y: 4 });
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output, lines 2–4:\nline 2\nline 3\nline 4"]);
  });

  it("highlights nothing while there is no output", () => {
    const { view, told } = openView("\n");
    view.handleInput(OUTPUT_KEYS.highlight);

    view.setText(buildLines(2));
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output:\nline 1\nline 2"]);
  });

  it("drops a highlight that new, shorter text no longer reaches", () => {
    const { view, told } = openView(buildLines(5));
    view.handleInput(OUTPUT_KEYS.highlight);

    view.setText(buildLines(2));
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output:\nline 1\nline 2"]);
  });

  it("starts a highlight at the last line on screen when scrolled up", () => {
    const { view, readBody, told } = openView(buildLines(50));
    readBody();
    view.handleInput(MOVE_KEYS.rowAbove);
    view.handleInput(MOVE_KEYS.rowAbove);

    view.handleInput(OUTPUT_KEYS.highlight);
    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output, line 48:\nline 48"]);
  });

  it("drops a highlight on escape, closing only on the next one", () => {
    const { view, told, closes } = openView(buildLines(2));

    view.handleInput(OUTPUT_KEYS.highlight);
    view.handleInput("tui.select.cancel");
    const closedOnFirst = closes.count;
    view.handleInput(OUTPUT_KEYS.tellAgent);
    view.handleInput("tui.select.cancel");

    expect({ closedOnFirst, told, closes: closes.count }).toEqual({
      closedOnFirst: 0,
      told: ["jest output:\nline 1\nline 2"],
      closes: 1,
    });
  });

  it("tells the agent the whole output, as plain text under its title", () => {
    const { view, told } = openView("\x1b[31mFAIL\x1b[0m login\nexpected 2 to be 3\n");

    view.handleInput(OUTPUT_KEYS.tellAgent);

    expect(told).toEqual(["jest output:\nFAIL login\nexpected 2 to be 3"]);
  });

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

  it("says which lines of how many are on screen, and how to scroll, highlight, tell the agent and close", () => {
    const { view } = openView(buildLines(100));
    const edges = () => {
      const shown = view.render(60).map(stripVTControlCharacters);
      return [shown[0], shown.at(-1)];
    };

    const atEnd = edges();
    view.handleInput("\x1b[H");

    expect([atEnd, edges()]).toEqual([
      [
        "╭─ jest output ─────────────────────────────── 71-100/100 ─╮",
        "╰─ j/k scroll · v highlight · t tell agent · esc close ────╯",
      ],
      [
        "╭─ jest output ───────────────────────────────── 1-30/100 ─╮",
        "╰─ j/k scroll · v highlight · t tell agent · esc close ────╯",
      ],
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
