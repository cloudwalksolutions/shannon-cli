import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { buildDock, openDock, options, waitForOverlayHandle } from "./docks.ts";
import { alt, fakeUi, stubPanel } from "./doubles.ts";

describe("the dock the panels open in", () => {
  it("draws again when asked while it is open, and does nothing while it is closed", () => {
    const { ui, dock } = openDock("toggle", { panels: [stubPanel("PRs")] });

    dock.redraw();
    const whileOpen = ui.renders.count;
    dock.toggle();
    dock.redraw();

    expect({ whileOpen, afterClosing: ui.renders.count - whileOpen }).toEqual({
      whileOpen: 1,
      afterClosing: 0,
    });
  });

  it("leaves its panels going once it is closed, for whoever shows them next", () => {
    let stops = 0;
    const { ui, dock } = openDock("toggle", {
      panels: [stubPanel("PRs", { close: () => stops++ })],
    });

    dock.toggle();

    expect({ stops, closed: ui.opened[0].closed }).toEqual({ stops: 0, closed: true });
  });

  it("resizes between 20% and 80% of the terminal, reporting each width", () => {
    const widths: number[] = [];
    const { ui, dock } = openDock("toggle", { width: 75, onWidth: (width) => widths.push(width) });
    dock.widen();
    dock.widen();
    const widest = ui.overlayWidth();
    dock.setWidth(5);

    expect({ widest, narrowest: ui.overlayWidth(), widths }).toEqual({
      widest: "80%",
      narrowest: "20%",
      widths: [80, 80, 20],
    });
  });

  it("opens within 20% to 80% even when the width it is given is not", () => {
    const opensAt = (width: number) => openDock("toggle", { width }).ui.opened[0].shownWith.width;

    expect([opensAt(500), opensAt(3), opensAt(35.5)]).toEqual(["80%", "20%", "36%"]);
  });

  it("resizes by dragging its left border", () => {
    const widths: number[] = [];
    const { ui } = openDock("toggle", { onWidth: (width) => widths.push(width) });
    const { component } = ui.opened[0];
    const at = (type: string, screenX: number) => ({
      type,
      button: "left",
      x: screenX - 65,
      screenX,
      width: 35,
    });

    const press = component.handleMouse(at("press", 65));
    component.handleMouse(at("drag", 62));
    component.handleMouse(at("drag", 60));
    const whileDragging = [...widths];
    component.handleMouse(at("release", 60));
    component.handleMouse(at("drag", 50));

    expect({ press, whileDragging, widths }).toEqual({
      press: { capture: true },
      whileDragging: [],
      widths: [40],
    });
  });

  it("shows itself again at the new width, keeping its window and focus", async () => {
    const { ui, dock } = openDock("focus");
    await waitForOverlayHandle();

    dock.widen();
    await waitForOverlayHandle();

    const [before, after] = ui.opened;
    expect({
      beforeClosed: before.closed,
      width: after?.shownWith.width,
      sameWindow: after?.component === before.component,
      focused: after?.focused,
    }).toEqual({ beforeClosed: true, width: "40%", sameWindow: true, focused: true });
  });

  it("answers one of its own keys set to a capital letter when that letter is typed with shift", () => {
    const modes: string[] = [];
    const keys = { ...options.keys, mode: "M" as never };
    const { press } = openDock("focus", { keys, onMode: (mode) => modes.push(mode) });

    press("m");
    const afterTheSmallLetter = [...modes];
    press("M");

    expect({ afterTheSmallLetter, modes }).toEqual({
      afterTheSmallLetter: [],
      modes: ["vertical"],
    });
  });

  it("answers its own resize, git app and close keys while it holds the keyboard", () => {
    const widths: number[] = [];
    let gitApps = 0;
    const { ui, press } = openDock("focus", {
      onWidth: (width) => widths.push(width),
      gitApp: () => gitApps++,
    });

    press(alt("."));
    press(alt(","));
    press(alt("g"));
    press(alt("o"));

    expect({ widths, gitApps, closed: ui.opened.every((entry) => entry.closed) }).toEqual({
      widths: [40, 35],
      gitApps: 1,
      closed: true,
    });
  });

  it("opens the git app when the keys of its setting are typed in a row, not with another key between", () => {
    let gitApps = 0;
    const keys = { ...options.keys, gitApp: "lg" as never };
    const { press } = openDock("focus", { keys, gitApp: () => gitApps++ });
    const opensAfter = (...pressed: string[]) => {
      for (const key of pressed) press(key);
      return gitApps;
    };

    expect([opensAfter("l"), opensAfter("j", "g"), opensAfter("g"), opensAfter("l", "g")]).toEqual([
      0, 0, 0, 1,
    ]);
  });

  it("starts keys typed in a row over when one of its own keys comes between them", () => {
    let tops = 0;
    const { press } = openDock("focus", {
      panels: [stubPanel("PRs", { moveToTop: () => tops++ })],
    });

    press("g");
    press(alt("."));
    press("g");

    expect(tops).toBe(0);
  });

  it("takes a named key as one key, not as letters to type in a row", () => {
    let gitApps = 0;
    const keys = { ...options.keys, gitApp: "space" as const };
    const { press } = openDock("focus", { keys, gitApp: () => gitApps++ });

    press(" ");

    expect(gitApps).toBe(1);
  });

  it("on its focus key takes the keyboard back when it gave it away, and hides when it holds it", async () => {
    const { ui, dock, press } = openDock("focus");
    const [shown] = ui.opened;
    await waitForOverlayHandle();

    press(" ");
    const afterSpace = shown.focused;
    dock.focus();
    const afterFocusKey = { focused: shown.focused, closed: shown.closed };
    press(alt("n"));

    expect({
      afterSpace,
      afterFocusKey,
      closedByFocusKey: shown.closed,
      opened: ui.opened.length,
    }).toEqual({
      afterSpace: false,
      afterFocusKey: { focused: true, closed: false },
      closedByFocusKey: true,
      opened: 1,
    });
  });

  it("in horizontal mode shows its panels side by side below the editor, taking the keyboard and handing it back", () => {
    const ui = fakeUi();
    const editor = { name: "the editor" };
    ui.setFocus(editor);
    const dock = buildDock(ui, { mode: "horizontal" });

    dock.focus();
    const shown = ui.belowEditorWidget();
    const whileFocused = ui.focusedComponent() === shown;
    shown?.handleInput(" ");
    const afterSpace = ui.focusedComponent();
    dock.toggle();

    expect({
      top: stripVTControlCharacters(shown?.render(40)[0] ?? ""),
      whileFocused,
      afterSpace,
      stillShown: ui.belowEditorWidget() !== undefined,
    }).toEqual({
      top: "╭─ PRs ────────────╮╭─ Runs ───────────╮",
      whileFocused: true,
      afterSpace: editor,
      stillShown: false,
    });
  });

  it("changes from float to vertical to horizontal and back on its mode key, keeping its window and the keyboard", async () => {
    const modes: string[] = [];
    const { ui, press } = openDock("focus", { onMode: (mode) => modes.push(mode) });
    const window = ui.opened[0].component;
    await waitForOverlayHandle();
    const afterTheModeKey = async () => {
      press(alt("m"));
      await waitForOverlayHandle();
      const floating = ui.opened.find((entry) => !entry.closed);
      return {
        rows: window.render(40).length,
        floating: floating?.component === window,
        belowEditorWidget: ui.belowEditorWidget() === window,
        hasKeyboard: floating?.focused ?? ui.focusedComponent() === window,
      };
    };

    expect([await afterTheModeKey(), await afterTheModeKey(), await afterTheModeKey()]).toEqual([
      { rows: 40, floating: true, belowEditorWidget: false, hasKeyboard: true },
      { rows: 2, floating: false, belowEditorWidget: true, hasKeyboard: true },
      { rows: 4, floating: true, belowEditorWidget: false, hasKeyboard: true },
    ]);
    expect(modes).toEqual(["vertical", "horizontal", "float"]);
  });

  it("on ? shows the keys of the panel with the keyboard, then its own, in two columns", () => {
    const shown: { title: string; text: string }[] = [];
    const keys = () => [{ key: "w" as const, hint: "watch", act: () => {} }];
    const { press } = openDock("focus", {
      panels: [stubPanel("Runs", { keys })],
      showKeys: (title, text) => shown.push({ title, text }),
    });

    press("?");

    const [{ title, text }] = shown;
    const lines = text.split("\n");
    expect({ title, first: lines[0], own: lines.slice(-6) }).toEqual({
      title: "Runs keys",
      first: "w            watch",
      own: [
        "alt+n alt+o  hide the panels",
        "alt+, alt+.  narrower or wider",
        "alt+m        float, vertical or horizontal",
        "alt+h        hide this panel",
        "alt+s        show hidden panels",
        "alt+g        lazygit",
      ],
    });
  });

  it("hands the keyboard back when it is closed in horizontal mode while holding it", () => {
    const ui = fakeUi();
    const editor = { name: "the editor" };
    ui.setFocus(editor);
    const dock = buildDock(ui, { mode: "horizontal" });
    dock.focus();

    dock.toggle();

    expect({ editorHasTheKeyboard: ui.focusedComponent() === editor }).toEqual({
      editorHasTheKeyboard: true,
    });
  });

  it("leaves its width alone in horizontal mode, where the panels span the terminal", () => {
    const widths: number[] = [];
    const ui = fakeUi();
    const dock = buildDock(ui, { mode: "horizontal", onWidth: (width) => widths.push(width) });
    dock.focus();

    dock.widen();
    dock.narrow();

    expect(widths).toEqual([]);
  });

  it("gives the keyboard back to the editor on escape", async () => {
    const { ui, press } = openDock("focus");
    await waitForOverlayHandle();

    const focusedFirst = ui.opened[0].focused;
    press("tui.select.cancel");

    expect({
      focusedFirst,
      focusedAfter: ui.opened[0].focused,
      closed: ui.opened[0].closed,
    }).toEqual({
      focusedFirst: true,
      focusedAfter: false,
      closed: false,
    });
  });

  it("hides the focused panel", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui, press } = openDock("focus", { panels: [row("PRs"), row("Runs")] });

    press(alt("h"));

    const shown = ui.opened[0].component.render(20).map(stripVTControlCharacters);
    expect(shown.filter((line) => line.includes("row"))).toEqual(["│ Runs row         │"]);
  });

  it("keeps a hidden panel hidden after closing and opening", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui, dock, press } = openDock("focus", { panels: [row("PRs"), row("Runs")] });

    press(alt("h"));
    dock.toggle();
    dock.toggle();

    const shown = ui.opened[1].component.render(20).map(stripVTControlCharacters);
    expect(shown.filter((line) => line.includes("row"))).toEqual(["│ Runs row         │"]);
  });

  it("closes when its only panel is hidden", () => {
    const { ui, press } = openDock("focus", { panels: [stubPanel("PRs")] });

    press(alt("h"));

    expect(ui.opened[0].closed).toBe(true);
  });

  it("opens with every panel after all were hidden", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui, dock, press } = openDock("focus", { panels: [row("PRs"), row("Runs")] });

    press(alt("h"));
    press(alt("h"));
    dock.toggle();

    const shown = ui.opened[1].component.render(20).map(stripVTControlCharacters);
    expect(shown.filter((line) => line.includes("row"))).toEqual([
      "│ PRs row          │",
      "│ Runs row         │",
    ]);
  });

  it("shows every hidden panel again", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui, press } = openDock("focus", { panels: [row("PRs"), row("Runs")] });

    press(alt("h"));
    press(alt("s"));

    const shown = ui.opened.at(-1)?.component.render(20).map(stripVTControlCharacters) ?? [];
    expect(shown.filter((line) => line.includes("row"))).toEqual([
      "│ PRs row          │",
      "│ Runs row         │",
    ]);
  });

  it("starts with the saved panels hidden, ignoring names it has no panel for", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui } = openDock("toggle", {
      panels: [row("PRs"), row("Runs")],
      hidden: ["PRs", "Gone"],
    });

    const shown = ui.opened[0].component.render(20).map(stripVTControlCharacters);
    expect(shown.filter((line) => line.includes("row"))).toEqual(["│ Runs row         │"]);
  });

  it("starts with every panel when all were saved hidden", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui } = openDock("toggle", {
      panels: [row("PRs"), row("Runs")],
      hidden: ["PRs", "Runs"],
    });

    const shown = ui.opened[0].component.render(20).map(stripVTControlCharacters);
    expect(shown.filter((line) => line.includes("row"))).toEqual([
      "│ PRs row          │",
      "│ Runs row         │",
    ]);
  });

  it("reports which panels are hidden", () => {
    const reported: string[][] = [];
    const { press } = openDock("focus", {
      panels: [stubPanel("PRs"), stubPanel("Runs")],
      onHidden: (names) => reported.push(names),
    });

    press(alt("h"));
    press(alt("s"));
    press(alt("h"));
    press(alt("h"));

    expect(reported).toEqual([["PRs"], [], ["PRs"], []]);
  });

  it("leaves the panels alone when nothing is hidden", async () => {
    const { ui, press } = openDock("focus", { panels: [stubPanel("PRs"), stubPanel("Runs")] });
    await waitForOverlayHandle();

    press("l");
    press(alt("s"));

    expect({ windows: ui.opened.length, focusedOn: ui.opened[0].component.render(20)[2] }).toEqual({
      windows: 1,
      focusedOn: expect.stringContaining("Runs"),
    });
  });

  it("focuses the panel before when the last one is hidden", async () => {
    const { ui, press } = openDock("focus", { panels: [stubPanel("PRs"), stubPanel("Runs")] });
    await waitForOverlayHandle();

    press("l");
    press(alt("h"));

    const shown = ui.opened[0].component.render(20).map(stripVTControlCharacters);
    expect(shown).toEqual(["╭─ PRs ────────────╮", "╰─ ? keys ─────────╯"]);
  });

  it("opens on the right at its width without taking the keyboard, framing its panels in order", () => {
    const row = (title: string) => stubPanel(title, { render: () => [`${title} row`] });
    const { ui } = openDock("toggle", { width: 40, panels: [row("PRs"), row("Runs")] });

    const [{ options: opened, shownWith, focused, component }] = ui.opened;
    expect({ overlay: opened.overlay, shownWith, focused }).toEqual({
      overlay: true,
      shownWith: { anchor: "top-right", width: "40%", minWidth: 28, nonCapturing: true },
      focused: false,
    });
    expect(component.render(20).map(stripVTControlCharacters)).toEqual([
      "╭─ PRs ────────────╮",
      "│ PRs row          │",
      "╰─ alt+n focus ────╯",
      "╭─ Runs ───────────╮",
      "│ Runs row         │",
      "╰─ alt+n focus ────╯",
    ]);
  });
});
