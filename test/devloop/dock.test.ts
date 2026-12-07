import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { newDock, openDock, options, waitForTheOverlaysHandle } from "./docks.ts";
import { alt, fakeUi, stubPanel } from "./doubles.ts";

describe("Dock", () => {
  it("draws again when asked while it is open, and does nothing while it is closed", () => {
    const { ui, dock } = openDock("toggle", { panels: [stubPanel("PRs")] });

    dock.redraw();
    const whileOpen = ui.renders.count;
    dock.toggle();
    dock.redraw();

    expect({ whileOpen, afterClosing: ui.renders.count - whileOpen }).toEqual({ whileOpen: 1, afterClosing: 0 });
  });

  it("leaves its panels going once it is closed, for whoever shows them next", () => {
    let stops = 0;
    const { ui, dock } = openDock("toggle", { panels: [stubPanel("PRs", { stop: () => stops++ })] });

    dock.toggle();

    expect({ stops, closed: ui.opened[0].closed }).toEqual({ stops: 0, closed: true });
  });

  it("resizes between 20% and 80% of the terminal, reporting each width", () => {
    const widths: number[] = [];
    const { ui, dock } = openDock("toggle", { width: 75, onWidth: (width) => widths.push(width) });
    const overlayWidth = () => ui.opened.at(-1)?.shownWith.width;

    dock.wider();
    dock.wider();
    const widest = overlayWidth();
    dock.setWidth(5);

    expect({ widest, narrowest: overlayWidth(), widths }).toEqual({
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
    const at = (type: string, screenX: number) => ({ type, button: "left", x: screenX - 65, screenX, width: 35 });

    const press = component.handleMouse(at("press", 65));
    component.handleMouse(at("drag", 62));
    component.handleMouse(at("drag", 60));
    const whileDragging = [...widths];
    component.handleMouse(at("release", 60));
    component.handleMouse(at("drag", 50));

    expect({ press, whileDragging, widths }).toEqual({ press: { capture: true }, whileDragging: [], widths: [40] });
  });

  it("shows itself again at the new width, keeping its window and focus", async () => {
    const { ui, dock } = openDock("focus");
    await waitForTheOverlaysHandle();

    dock.wider();
    await waitForTheOverlaysHandle();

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

    expect({ afterTheSmallLetter, modes }).toEqual({ afterTheSmallLetter: [], modes: ["vertical"] });
  });

  it("answers its own resize, lazygit and close keys while it holds the keyboard", () => {
    const widths: number[] = [];
    let lazygits = 0;
    const { ui, press } = openDock("focus", { onWidth: (width) => widths.push(width), lazygit: () => lazygits++ });

    press(alt("."));
    press(alt(","));
    press(alt("g"));
    press(alt("o"));

    expect({ widths, lazygits, closed: ui.opened.every((entry) => entry.closed) }).toEqual({
      widths: [40, 35],
      lazygits: 1,
      closed: true,
    });
  });

  it("opens lazygit when the keys of its setting are typed in a row, not with another key between", () => {
    let lazygits = 0;
    const keys = { ...options.keys, lazygit: "lg" as never };
    const { press } = openDock("focus", { keys, lazygit: () => lazygits++ });
    const opensAfter = (...pressed: string[]) => {
      for (const key of pressed) press(key);
      return lazygits;
    };

    expect([opensAfter("l"), opensAfter("j", "g"), opensAfter("g"), opensAfter("l", "g")]).toEqual([0, 0, 0, 1]);
  });

  it("starts keys typed in a row over when one of its own keys comes between them", () => {
    let tops = 0;
    const { press } = openDock("focus", { panels: [stubPanel("PRs", { toTop: () => tops++ })] });

    press("g");
    press(alt("."));
    press("g");

    expect(tops).toBe(0);
  });

  it("takes a named key as one key, not as letters to type in a row", () => {
    let lazygits = 0;
    const keys = { ...options.keys, lazygit: "space" as const };
    const { press } = openDock("focus", { keys, lazygit: () => lazygits++ });

    press(" ");

    expect(lazygits).toBe(1);
  });

  it("on its focus key takes the keyboard back when it gave it away, and hides when it holds it", async () => {
    const { ui, dock, press } = openDock("focus");
    const [shown] = ui.opened;
    await waitForTheOverlaysHandle();

    press(" ");
    const afterSpace = shown.focused;
    dock.focus();
    const afterFocusKey = { focused: shown.focused, closed: shown.closed };
    press(alt("n"));

    expect({ afterSpace, afterFocusKey, closedByFocusKey: shown.closed, opened: ui.opened.length }).toEqual({
      afterSpace: false,
      afterFocusKey: { focused: true, closed: false },
      closedByFocusKey: true,
      opened: 1,
    });
  });

  it("in horizontal mode shows its panels side by side below the editor, taking the keyboard and handing it back", () => {
    const ui = fakeUi();
    const editor = { name: "the editor" };
    ui.keyboard.owner = editor;
    const dock = newDock(ui, { mode: "horizontal" });

    dock.focus();
    const shown = ui.widgets.get("devloop");
    const whileFocused = ui.keyboard.owner === shown?.component;
    shown?.component.handleInput(" ");
    const afterSpace = ui.keyboard.owner;
    dock.toggle();

    expect({
      placement: shown?.options?.placement,
      top: stripVTControlCharacters(shown?.component.render(40)[0] ?? ""),
      whileFocused,
      afterSpace,
      stillShown: ui.widgets.has("devloop"),
    }).toEqual({
      placement: "belowEditor",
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
    await waitForTheOverlaysHandle();
    const afterTheModeKey = async () => {
      press(alt("m"));
      await waitForTheOverlaysHandle();
      const floating = ui.opened.find((entry) => !entry.closed);
      const below = ui.widgets.get("devloop");
      return {
        rows: window.render(40).length,
        floating: floating?.component === window,
        belowTheEditor: below?.component === window,
        hasKeyboard: floating?.focused ?? ui.keyboard.owner === window,
      };
    };

    expect([await afterTheModeKey(), await afterTheModeKey(), await afterTheModeKey()]).toEqual([
      { rows: 40, floating: true, belowTheEditor: false, hasKeyboard: true },
      { rows: 2, floating: false, belowTheEditor: true, hasKeyboard: true },
      { rows: 4, floating: true, belowTheEditor: false, hasKeyboard: true },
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
    expect({ title, first: lines[0], own: lines.slice(-4) }).toEqual({
      title: "Runs keys",
      first: "w            watch",
      own: [
        "alt+n alt+o  hide the panels",
        "alt+, alt+.  narrower or wider",
        "alt+m        float, vertical or horizontal",
        "alt+g        lazygit",
      ],
    });
  });

  it("hands the keyboard back when it is closed in horizontal mode while holding it", () => {
    const ui = fakeUi();
    const editor = { name: "the editor" };
    ui.keyboard.owner = editor;
    const dock = newDock(ui, { mode: "horizontal" });
    dock.focus();

    dock.toggle();

    expect({ editorHasTheKeyboard: ui.keyboard.owner === editor }).toEqual({ editorHasTheKeyboard: true });
  });

  it("leaves its width alone in horizontal mode, where the panels span the terminal", () => {
    const widths: number[] = [];
    const ui = fakeUi();
    const dock = newDock(ui, { mode: "horizontal", onWidth: (width) => widths.push(width) });
    dock.focus();

    dock.wider();
    dock.narrower();

    expect(widths).toEqual([]);
  });

  it("gives the keyboard back to the editor on escape", async () => {
    const { ui, press } = openDock("focus");
    await waitForTheOverlaysHandle();

    const focusedFirst = ui.opened[0].focused;
    press("tui.select.cancel");

    expect({ focusedFirst, focusedAfter: ui.opened[0].focused, closed: ui.opened[0].closed }).toEqual({
      focusedFirst: true,
      focusedAfter: false,
      closed: false,
    });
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
