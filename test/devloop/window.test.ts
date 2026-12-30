import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findDockMode } from "../../cmd/agent/extensions/devloop/dock-mode.ts";
import { MOVE_KEYS, REFRESH_KEY } from "../../cmd/agent/extensions/devloop/key.ts";
import { Keyboard } from "../../cmd/agent/extensions/devloop/keyboard.ts";
import { CONFIRM, type Key, type Panel } from "../../cmd/agent/extensions/devloop/panel.ts";
import { DevloopWindow } from "../../cmd/agent/extensions/devloop/window.ts";
import { literalKeybindings, stubPaint, stubPanel, taggedFg } from "./doubles.ts";

const buildPanels = () => [stubPanel("PRs"), stubPanel("Runs"), stubPanel("Tests")];

function buildFocusedKeyboard() {
  let focused = true;
  const keyboard = new Keyboard();
  const handle = {
    focus: () => {
      focused = true;
    },
    unfocus: () => {
      focused = false;
    },
    isFocused: () => focused,
  };
  keyboard.attach(handle, { focus: false });
  return keyboard;
}

function openWindow(
  panels: Panel[] = buildPanels(),
  {
    terminalRows = 60,
    theme = stubPaint,
    mode = "float" as "float" | "vertical" | "horizontal",
    showKeys = (_title: string, _keys: string[][]) => {},
  } = {},
) {
  const renders = { count: 0 };
  const keyboard = buildFocusedKeyboard();
  const window = new DevloopWindow(
    { requestRender: () => renders.count++, terminal: { rows: terminalRows } },
    theme,
    literalKeybindings,
    panels,
    {
      resizeTo() {},
      commands: [],
      focusKey: "alt+n",
      readMode: () => findDockMode(mode),
      keyboard,
      showKeys,
    },
  );
  return { window, keyboard, renders, press: (key: string) => window.handleInput(key) };
}

describe("the window that holds the panels", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts the keyboard on the first panel, moving its selection with j, k and the arrow keys", () => {
    const moves: string[] = [];
    const moving = (title: string) =>
      stubPanel(title, { move: (delta) => moves.push(`${title} ${delta}`) > 0 });
    const { press } = openWindow([moving("PRs"), moving("Runs")]);

    for (const key of ["j", "tui.select.down", "k", "tui.select.up"]) press(key);

    expect(moves).toEqual(["PRs 1", "PRs 1", "PRs -1", "PRs -1"]);
  });

  it("goes into the panel below from a panel's last row, landing on its first row", () => {
    const below: string[] = [];
    const atItsLastRow = stubPanel("PRs", { move: () => false });
    const next = stubPanel("Runs", {
      moveToTop: () => below.push("top"),
      move: (delta) => {
        below.push(`move ${delta}`);
        return true;
      },
    });
    const { press } = openWindow([atItsLastRow, next]);

    press(MOVE_KEYS.rowBelow);
    press(MOVE_KEYS.rowBelow);

    expect(below).toEqual(["top", "move 1"]);
  });

  it("goes into the panel above from a panel's first row, landing on its last row", () => {
    const above: string[] = [];
    const previous = stubPanel("PRs", {
      moveToBottom: () => above.push("bottom"),
      move: (delta) => {
        above.push(`move ${delta}`);
        return true;
      },
    });
    const atItsFirstRow = stubPanel("Runs", { move: () => false });
    const { press } = openWindow([previous, atItsFirstRow]);
    press(MOVE_KEYS.nextPanel);

    press(MOVE_KEYS.rowAbove);
    press(MOVE_KEYS.rowAbove);

    expect(above).toEqual(["bottom", "move -1"]);
  });

  it("moves to the next panel and back to the previous, by letter or arrow, stopping at the first and last", () => {
    const moved: string[] = [];
    const named = (title: string) => stubPanel(title, { move: () => moved.push(title) > 0 });
    const { press } = openWindow([named("PRs"), named("Runs"), named("Tests")]);
    const panelAfter = (...keys: string[]) => {
      for (const key of keys) press(key);
      press(MOVE_KEYS.rowBelow);
      return moved.at(-1);
    };

    const { previousPanel, nextPanel } = MOVE_KEYS;
    const reached = [
      panelAfter(previousPanel),
      panelAfter(nextPanel),
      panelAfter(nextPanel, nextPanel),
      panelAfter(previousPanel),
      panelAfter("tui.editor.cursorRight"),
      panelAfter("tui.editor.cursorLeft", "tui.editor.cursorLeft"),
    ];

    expect(reached).toEqual(["PRs", "Runs", "Tests", "Runs", "Tests", "PRs"]);
  });

  it("reloads every panel that can be reloaded on refresh, whichever panel has the keyboard", () => {
    const reloaded: string[] = [];
    const spyRefreshPanel = (title: string) =>
      stubPanel(title, { refresh: () => reloaded.push(title) });
    const { press } = openWindow([
      spyRefreshPanel("PRs"),
      spyRefreshPanel("Runs"),
      stubPanel("Tests"),
    ]);

    press(MOVE_KEYS.nextPanel);
    press(REFRESH_KEY);

    expect(reloaded).toEqual(["PRs", "Runs"]);
  });

  it("goes to the top of the panel on gg, not on one g or with another key between", () => {
    let tops = 0;
    const { press } = openWindow([stubPanel("PRs", { moveToTop: () => tops++ })]);
    const topsAfter = (...keys: string[]) => {
      for (const key of keys) press(key);
      return tops;
    };

    expect([topsAfter("g"), topsAfter("z", "g"), topsAfter("z"), topsAfter("g", "g")]).toEqual([
      0, 0, 0, 1,
    ]);
  });

  it("goes to the bottom of the panel on G", () => {
    const went: string[] = [];
    const { press } = openWindow([stubPanel("PRs", { moveToBottom: () => went.push("bottom") })]);

    press("G");

    expect(went).toEqual(["bottom"]);
  });

  it("gives the keyboard back to the chat on space", () => {
    const { keyboard, press } = openWindow();

    press(" ");

    expect(keyboard.isFocused()).toBe(false);
  });

  it("hands a key to the panel that has the keyboard, enter included, drawing again only when it was one of its keys", () => {
    const acted: string[] = [];
    const keyed = (title: string) =>
      stubPanel(title, {
        keys: () => [
          { key: CONFIRM, hint: "open", act: () => acted.push(`${title} enter`) },
          { key: "w", hint: "watch", act: () => acted.push(`${title} w`) },
        ],
      });
    const { renders, press } = openWindow([keyed("PRs"), keyed("Runs")]);
    press(MOVE_KEYS.nextPanel);
    const before = renders.count;

    press("tui.select.confirm");
    press("w");
    press("z");

    expect({ acted, drawn: renders.count - before }).toEqual({
      acted: ["Runs enter", "Runs w"],
      drawn: 2,
    });
  });

  it("writes its keys under the panel that has the keyboard, and how to reach it under the others", () => {
    const keys = (): Key[] => [
      { key: CONFIRM, hint: "open", act: () => {} },
      { key: "s", hint: "scope", act: () => {} },
    ];
    const { window, press } = openWindow([stubPanel("PRs", { keys }), stubPanel("Runs", { keys })]);
    const hints = () =>
      window
        .render(40)
        .filter((row) => row.includes("╰"))
        .map((row) => stripVTControlCharacters(row).replace(/ ─*╯$/, ""));

    const withKeyboard = hints();
    press("tui.select.cancel");

    expect([withKeyboard, hints()]).toEqual([
      ["╰─ enter open · s scope · ? keys", "╰─ alt+n focus"],
      ["╰─ alt+n focus", "╰─ alt+n focus"],
    ]);
  });

  it("ends its keys with the one that lists them all, leaving out any that would not fit whole", () => {
    const keys = (): Key[] => [
      { key: CONFIRM, hint: "open", act: () => {} },
      { key: "s", hint: "scope", act: () => {} },
    ];
    const { window } = openWindow([stubPanel("PRs", { keys })]);
    const bottomAt = (width: number) => stripVTControlCharacters(window.render(width).at(-1) ?? "");

    expect([bottomAt(40), bottomAt(24), bottomAt(23)]).toEqual([
      "╰─ enter open · s scope · ? keys ──────╯",
      "╰─ enter open · ? keys ╯",
      "╰─ ? keys ────────────╯",
    ]);
  });

  it("on ? hands the dock every key of the panel with the keyboard, then the keys that move around", () => {
    const keys = (): Key[] => [
      { key: CONFIRM, hint: "open", act: () => {} },
      { key: "s", hint: "scope", act: () => {} },
    ];
    const shown: { title: string; keys: string[][] }[] = [];
    const { press } = openWindow([stubPanel("PRs", { keys })], {
      showKeys: (title, listed) => shown.push({ title, keys: listed }),
    });

    press("?");

    expect(shown).toEqual([
      {
        title: "PRs",
        keys: [
          ["enter", "open"],
          ["s", "scope"],
          [
            `${MOVE_KEYS.rowBelow} ${MOVE_KEYS.rowAbove}`,
            "row below or above, into the next panel past the last",
          ],
          [`${MOVE_KEYS.previousPanel} ${MOVE_KEYS.nextPanel}`, "previous or next panel"],
          ["gg G", "first or last row"],
          [REFRESH_KEY, "refresh"],
          ["space esc", "back to the chat"],
        ],
      },
    ]);
  });

  it("tells the panel which of its rows was clicked, and nothing for a click on its border", () => {
    const chose: string[] = [];
    const threeRows = (title: string) =>
      stubPanel(title, {
        render: () => ["a", "b", "c"],
        chooseRow: (row) => chose.push(`${title} ${row}`) > 0,
      });
    const { window } = openWindow([threeRows("PRs"), threeRows("Runs")]);
    window.render(30);
    const click = (y: number) =>
      window.handleMouse({ type: "press", button: "left", x: 5, y, screenX: 0, width: 30 });

    click(2);
    click(8);
    click(5);

    expect(chose).toEqual(["PRs 1", "Runs 2"]);
  });

  it("acts on the row double-clicked, not on a single click or a double-click on a border", () => {
    const acted: string[] = [];
    const threeRows = (title: string) =>
      stubPanel(title, {
        render: () => ["a", "b", "c"],
        handleDoubleClick: () => acted.push(title),
      });
    const { window } = openWindow([threeRows("PRs"), threeRows("Runs")]);
    window.render(30);
    const click = (y: number) =>
      window.handleMouse({ type: "click", button: "left", x: 5, y, screenX: 0, width: 30 });
    const doubleClick = (y: number) => [click(y), click(y)];

    click(2);
    doubleClick(5);
    doubleClick(7);

    expect(acted).toEqual(["Runs"]);
  });

  it.each([
    ["stacked", "float" as const, [0, 29]],
    ["side by side", "horizontal" as const, [0, 14, 15, 29]],
  ])(
    "does nothing on a click or a double-click on a side border, its panels %s",
    (_how, mode, borders) => {
      const done: string[] = [];
      const threeRows = (title: string) =>
        stubPanel(title, {
          render: () => ["a", "b", "c"],
          chooseRow: (row) => done.push(`${title} chose ${row}`) > 0,
          handleDoubleClick: () => done.push(`${title} acted`),
        });
      const { window } = openWindow([threeRows("PRs"), threeRows("Runs")], { mode });
      window.render(30);

      for (const x of borders) {
        window.handleMouse({ type: "press", button: "left", x, y: 2, screenX: x, width: 30 });
        window.handleMouse({ type: "click", button: "left", x, y: 2, screenX: x, width: 30 });
        window.handleMouse({ type: "click", button: "left", x, y: 2, screenX: x, width: 30 });
      }

      expect(done).toEqual([]);
    },
  );

  it("does nothing on a double-click below a panel's last row, where the panel is taller than its rows", () => {
    let acts = 0;
    const oneRow = stubPanel("PRs", {
      render: () => ["a"],
      chooseRow: (row) => row === 0,
      handleDoubleClick: () => acts++,
    });
    const { window } = openWindow([oneRow], { mode: "vertical", terminalRows: 12 });
    window.render(30);
    const doubleClick = (y: number) => {
      for (const _click of [1, 2])
        window.handleMouse({ type: "click", button: "left", x: 5, y, screenX: 0, width: 30 });
    };

    doubleClick(4);
    const belowTheLastRow = acts;
    doubleClick(1);

    expect({ belowTheLastRow, onTheRow: acts }).toEqual({ belowTheLastRow: 0, onTheRow: 1 });
  });

  it("acts on each of two double-clicks made in quick succession, and not on two slow clicks", async () => {
    let acts = 0;
    const { window } = openWindow([
      stubPanel("PRs", { render: () => ["a"], handleDoubleClick: () => acts++ }),
    ]);
    window.render(30);
    const click = () =>
      window.handleMouse({ type: "click", button: "left", x: 5, y: 1, screenX: 0, width: 30 });

    for (let clicks = 0; clicks < 4; clicks++) click();
    const quick = acts;
    await vi.advanceTimersByTimeAsync(600);
    click();
    await vi.advanceTimersByTimeAsync(600);
    click();

    expect({ quick, afterTwoSlowClicks: acts }).toEqual({ quick: 2, afterTwoSlowClicks: 2 });
  });

  it("moves the keyboard to the panel clicked, leaving the wheel to the transcript", () => {
    const { window } = openWindow(buildPanels(), { theme: taggedFg });
    const accented = () =>
      window
        .render(30)
        .filter((row) => row.includes("╰"))
        .map((row) => row.startsWith("<accent>"));
    const rowBelow = (title: string) =>
      window.render(30).findIndex((row) => row.includes(title)) + 1;
    const click = (y: number) =>
      window.handleMouse({ type: "press", button: "left", x: 5, y, screenX: 0, width: 30 });

    const wheel = window.handleMouse({
      type: "wheel",
      button: "none",
      x: 5,
      y: 1,
      screenX: 0,
      width: 30,
    });
    const clicked = click(rowBelow("Runs"));
    const onRuns = accented();
    click(rowBelow("Tests"));
    const onTests = accented();
    click(1);

    expect({ wheel, clicked, accents: [onRuns, onTests, accented()] }).toEqual({
      wheel: undefined,
      clicked: { focus: true },
      accents: [
        [false, true, false],
        [false, false, true],
        [true, false, false],
      ],
    });
  });

  it("frames each panel under its title, giving each a share of the terminal's rows and the width inside its frame", () => {
    const asked: [number, number][] = [];
    const tall = (title: string) =>
      stubPanel(title, {
        render: (width, { rows }) => {
          asked.push([width, rows]);
          return Array.from({ length: 10 }, (_, i) => `${title} ${i + 1}`);
        },
      });
    const { window } = openWindow([tall("PRs"), tall("Runs"), tall("Tests")], { terminalRows: 20 });

    const shown = window.render(30).map(stripVTControlCharacters);

    expect({ asked, height: shown.length, first: shown.slice(0, 6) }).toEqual({
      asked: [
        [26, 4],
        [26, 4],
        [26, 4],
      ],
      height: 18,
      first: [
        "╭─ PRs ──────────────────────╮",
        "│ PRs 1                      │",
        "│ PRs 2                      │",
        "│ PRs 3                      │",
        "│ PRs 4                      │",
        "╰─ ? keys ───────────────────╯",
      ],
    });
  });

  it("lays its panels side by side, each a share of the width and as tall as the tallest", () => {
    const rows = (title: string, count: number) =>
      stubPanel(title, {
        render: () => Array.from({ length: count }, (_, i) => `${title} ${i + 1}`),
      });
    const { window } = openWindow([rows("PRs", 1), rows("Runs", 2)], { mode: "horizontal" });

    expect(window.render(40).map(stripVTControlCharacters)).toEqual([
      "╭─ PRs ────────────╮╭─ Runs ───────────╮",
      "│ PRs 1            ││ Runs 1           │",
      "│                  ││ Runs 2           │",
      "╰─ ? keys ─────────╯╰─ alt+n focus ────╯",
    ]);
  });

  it("fills the terminal's height in vertical mode, each panel taking an equal share however few rows it has", () => {
    const asked: number[] = [];
    const short = (title: string) =>
      stubPanel(title, {
        render: (_width, { rows }) => {
          asked.push(rows);
          return [`${title} 1`];
        },
      });
    const { window } = openWindow([short("PRs"), short("Runs")], {
      terminalRows: 30,
      mode: "vertical",
    });

    const shown = window.render(20).map(stripVTControlCharacters);

    expect({
      asked,
      height: shown.length,
      runsTitleAt: shown.findIndex((row) => row.includes("Runs")),
    }).toEqual({
      asked: [13, 13],
      height: 30,
      runsTitleAt: 15,
    });
  });

  it("gives each panel up to eight rows when they are side by side, not a third of the terminal", () => {
    const asked: number[] = [];
    const tall = (title: string) =>
      stubPanel(title, {
        render: (_width, { rows }) => {
          asked.push(rows);
          return Array.from({ length: 12 }, (_, i) => `${title} ${i + 1}`);
        },
      });
    const { window } = openWindow([tall("PRs"), tall("Runs"), tall("Tests")], {
      terminalRows: 20,
      mode: "horizontal",
    });

    const height = window.render(60).length;

    expect({ asked, height }).toEqual({ asked: [8, 8, 8], height: 10 });
  });

  it("takes a click without complaint when its panels, side by side, have no column each", () => {
    const { window } = openWindow(buildPanels(), { mode: "horizontal" });
    window.render(2);

    const clicked = () =>
      window.handleMouse({ type: "press", button: "left", x: 0, y: 0, screenX: 0, width: 2 });

    expect(clicked).not.toThrow();
  });

  it("finds the panel and row clicked by column when its panels are side by side", () => {
    const chose: string[] = [];
    const threeRows = (title: string) =>
      stubPanel(title, {
        render: () => ["a", "b", "c"],
        chooseRow: (row) => chose.push(`${title} ${row}`) > 0,
      });
    const { window } = openWindow([threeRows("PRs"), threeRows("Runs")], { mode: "horizontal" });
    window.render(40);
    const click = (x: number, y: number) =>
      window.handleMouse({ type: "press", button: "left", x, y, screenX: x, width: 40 });

    click(2, 1);
    click(25, 3);
    click(25, 0);

    expect(chose).toEqual(["PRs 0", "Runs 2"]);
  });

  it("takes a new click as a click when a drag's release never arrived", () => {
    const { window } = openWindow();
    const press = (x: number) =>
      window.handleMouse({ type: "press", button: "left", x, y: 1, screenX: x, width: 30 });

    const dragStart = press(0);

    expect([dragStart, press(5)]).toEqual([{ capture: true }, { focus: true }]);
  });

  it("spins while any panel is busy, until it is stopped", async () => {
    const busyPanel = stubPanel("Runs", {
      isBusy: () => true,
      render: (_width, { spin }) => [`spin ${spin}`],
    });
    const { window, renders } = openWindow([stubPanel("PRs"), busyPanel]);
    const spin = () => window.render(20)[3];

    const first = spin();
    await vi.advanceTimersByTimeAsync(80);
    const second = spin();
    window.stopSpinner();
    const rendersWhenStopped = renders.count;
    await vi.advanceTimersByTimeAsync(800);

    expect({ first, second, rendersAfterStop: renders.count - rendersWhenStopped }).toEqual({
      first: "│ spin 0           │",
      second: "│ spin 1           │",
      rendersAfterStop: 0,
    });
  });

  it("draws nothing again while no panel is busy", async () => {
    const { renders } = openWindow();

    await vi.advanceTimersByTimeAsync(800);

    expect(renders.count).toBe(0);
  });

  it("leaves its panels going when it is stopped", () => {
    const stopped: string[] = [];
    const spyClosePanel = (title: string) => stubPanel(title, { close: () => stopped.push(title) });
    const { window } = openWindow([spyClosePanel("PRs"), spyClosePanel("Runs")]);

    window.stopSpinner();

    expect(stopped).toEqual([]);
  });
});
