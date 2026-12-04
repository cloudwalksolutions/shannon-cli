import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dock, type DockUi } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { RunsView } from "../../cmd/agent/extensions/devloop/panel.ts";
import { plain, selection, tagged } from "./themes.ts";

type Component = {
  render(width: number): readonly string[];
  handleInput(data: string): void;
  handleMouse(event: { type: string; button: string; x?: number; y?: number; screenX?: number; width?: number }): unknown;
};

type Shown = { anchor: string; width: string; nonCapturing: boolean };

type Opened = {
  options: Record<string, unknown>;
  shownWith: Shown;
  component: Component;
  closed: boolean;
  focused: boolean;
};

const options = {
  everyMs: 1000,
  width: 35,
  onWidth: () => {},
  keys: { toggle: "alt+o", focus: "alt+n", narrower: "alt+,", wider: "alt+." },
  scopes: ["mine", "all"],
};

const noPrs = { prs: async () => ({ branch: "main", prs: [] }), open: () => {} };

const keybindings = { matches: (data: string, action: string) => data === action };

function fakeUi(theme = plain) {
  const opened: Opened[] = [];
  const renders = { count: 0 };
  const custom = (factory: (...args: unknown[]) => Component, options: Opened["options"]) =>
    new Promise<void>((resolve) => {
      const { overlayOptions } = options as { overlayOptions: Shown | (() => Shown) };
      const shownWith = typeof overlayOptions === "function" ? overlayOptions() : overlayOptions;
      const entry = { options, shownWith, closed: false, focused: false } as Opened;
      const tui = { requestRender: () => renders.count++ };
      const done = () => {
        entry.closed = true;
        resolve();
      };
      entry.component = factory(tui, theme, keybindings, done);
      opened.push(entry);
      (options.onHandle as (handle: unknown) => void)({
        focus: () => (entry.focused = true),
        unfocus: () => (entry.focused = false),
        isFocused: () => entry.focused,
      });
    });
  return { opened, renders, custom: custom as unknown as DockUi["custom"] };
}

describe("Dock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops loading once it is closed", async () => {
    const ui = fakeUi();
    let loads = 0;
    const dock = new Dock(ui, { ...noPrs, runs: async (): Promise<RunsView> => ({ branch: `b${++loads}`, runs: [] }) }, options);

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    dock.toggle();
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ loads, closed: ui.opened[0].closed }).toEqual({ loads: 1, closed: true });
  });

  it("resizes between 20% and 80% of the terminal, reporting each width", async () => {
    const ui = fakeUi();
    const widths: number[] = [];
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, {
      ...options,
      width: 75,
      onWidth: (width) => widths.push(width),
    });
    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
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

  it("resizes by dragging its left border", async () => {
    const ui = fakeUi();
    const widths: number[] = [];
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, {
      ...options,
      onWidth: (width) => widths.push(width),
    });
    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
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

  it("shows itself again at the new width, keeping its window, focus and polling", async () => {
    const ui = fakeUi();
    let loads = 0;
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: `b${++loads}`, runs: [] }) }, options);
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    dock.wider();
    await vi.advanceTimersByTimeAsync(0);

    const [before, after] = ui.opened;
    expect({
      beforeClosed: before.closed,
      width: after?.shownWith.width,
      sameWindow: after?.component === before.component,
      focused: after?.focused,
      loads,
    }).toEqual({ beforeClosed: true, width: "40%", sameWindow: true, focused: true, loads: 1 });
  });

  it("answers its own resize and close keys while it holds the keyboard", async () => {
    const ui = fakeUi();
    const widths: number[] = [];
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, {
      ...options,
      onWidth: (width) => widths.push(width),
    });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    ui.opened.at(-1)?.component.handleInput("\x1b.");
    await vi.advanceTimersByTimeAsync(0);
    ui.opened.at(-1)?.component.handleInput("\x1b,");
    await vi.advanceTimersByTimeAsync(0);
    ui.opened.at(-1)?.component.handleInput("\x1bo");

    expect({ widths, closed: ui.opened.every((entry) => entry.closed) }).toEqual({ widths: [40, 35], closed: true });
  });

  it("gives the keyboard back to the editor on escape", async () => {
    const ui = fakeUi();
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, options);

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    const focusedFirst = ui.opened[0].focused;
    ui.opened[0].component.handleInput("tui.select.cancel");

    expect({ focusedFirst, focusedAfter: ui.opened[0].focused, closed: ui.opened[0].closed }).toEqual({
      focusedFirst: true,
      focusedAfter: false,
      closed: false,
    });
  });

  it("starts the keyboard on the PRs, moving their selection with j and k", async () => {
    const ui = fakeUi(selection);
    const prs = async () => ({ branch: "main", prs: ["1", "2"].map((id) => ({ id, title: `t${id}`, branch: `b${id}`, url: "" })) });
    const dock = new Dock(ui, { ...noPrs, prs, runs: async () => ({ branch: "main", runs: [] }) }, options);
    const selected = () => ui.opened[0].component.render(30).find((line) => line.includes("["))?.match(/#(\d+)/)?.[1];

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    const first = selected();
    ui.opened[0].component.handleInput("j");

    expect([first, selected()]).toEqual(["1", "2"]);
  });

  it("shows the chosen PR's runs, loading them as soon as the choice changes", async () => {
    const ui = fakeUi();
    const asked: (string | undefined)[] = [];
    const prs = async () => ({ branch: "b1", prs: ["1", "2"].map((id) => ({ id, title: `t${id}`, branch: `b${id}`, url: "" })) });
    const runs = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "b1", runs: [] };
    };
    const dock = new Dock(ui, { ...noPrs, prs, runs }, { ...options, everyMs: 60_000 });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    ui.opened[0].component.handleInput("j");
    await vi.advanceTimersByTimeAsync(0);

    const title = ui.opened[0].component.render(30).find((line) => line.includes("Runs"));
    expect({ last: asked.at(-1), title: stripVTControlCharacters(title ?? "") }).toEqual({
      last: "b2",
      title: "╭─ Runs · b2 ────────────────╮",
    });
  });

  it("opens the chosen PR on enter", async () => {
    const ui = fakeUi();
    const opened: string[] = [];
    const prs = async () => ({ branch: "main", prs: [{ id: "9", title: "SSO", branch: "b9", url: "" }] });
    const dock = new Dock(ui, { prs, runs: async () => ({ branch: "main", runs: [] }), open: (pr) => opened.push(pr.id) }, options);
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    ui.opened[0].component.handleInput("tui.select.confirm");

    expect(opened).toEqual(["9"]);
  });

  it("switches to the next PR scope on s, wrapping around, and loads it at once", async () => {
    const ui = fakeUi();
    const asked: string[] = [];
    const prs = async (scope: string) => {
      asked.push(scope);
      return { branch: "main", prs: [] };
    };
    const dock = new Dock(ui, { ...noPrs, prs, runs: async () => ({ branch: "main", runs: [] }) }, { ...options, everyMs: 60_000 });
    const title = () => stripVTControlCharacters(ui.opened[0].component.render(30)[0]);
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    ui.opened[0].component.handleInput("s");
    await vi.advanceTimersByTimeAsync(0);
    const switched = title();
    ui.opened[0].component.handleInput("s");
    await vi.advanceTimersByTimeAsync(0);

    expect({ asked, switched, back: title() }).toEqual({
      asked: ["mine", "all", "mine"],
      switched: "╭─ PRs · all ────────────────╮",
      back: "╭─ PRs · mine ───────────────╮",
    });
  });

  it("moves the keyboard to the section clicked", async () => {
    const ui = fakeUi(tagged);
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, options);
    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    const { component } = ui.opened[0];
    const accented = () => component.render(30).filter((line) => line.includes("╰")).map((line) => line.startsWith("<accent>"));
    const rows = component.render(30).length;

    component.handleMouse({ type: "press", button: "left", x: 5, y: rows - 2 });
    const onRuns = accented();
    component.handleMouse({ type: "press", button: "left", x: 5, y: 1 });

    expect([onRuns, accented()]).toEqual([
      [false, true],
      [true, false],
    ]);
  });

  it("moves the keyboard to the runs on the focus key, choosing a run with j, k and the arrow keys", async () => {
    const ui = fakeUi(selection);
    const runs = ["ci", "lint", "docs"].map((name) => ({ id: name, name, url: "", status: "pass" as const }));
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs }) }, options);
    const selected = () => ui.opened[0].component.render(30).find((line) => line.includes("["))?.match(/✓ (\w+)/)?.[1];

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");
    const seen = [selected()];
    for (const key of ["j", "tui.select.down", "k", "tui.select.up"]) {
      ui.opened[0].component.handleInput(key);
      seen.push(selected());
    }

    expect(seen).toEqual(["ci", "lint", "docs", "lint", "ci"]);
  });

  it("frames the section that has the keyboard in the accent color", async () => {
    const ui = fakeUi(tagged);
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, options);

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    const bottoms = ui.opened[0].component.render(30).filter((line) => line.includes("╰"));

    expect(bottoms.map((line) => line.startsWith("<accent>"))).toEqual([true, false]);
  });

  it("takes the keyboard on a left click and leaves the wheel to the transcript", async () => {
    const ui = fakeUi();
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, options);
    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    const { component } = ui.opened[0];

    expect([
      component.handleMouse({ type: "wheel", button: "none" }),
      component.handleMouse({ type: "press", button: "left" }),
    ]).toEqual([undefined, { focus: true }]);
  });

  it("spins a running run's icon until it is closed", async () => {
    const ui = fakeUi();
    const view: RunsView = { branch: "main", runs: [{ id: "1", name: "ci", url: "", status: "running" }] };
    const dock = new Dock(ui, { ...noPrs, runs: async () => view }, { ...options, everyMs: 60_000 });
    const icon = () => stripVTControlCharacters(ui.opened[0].component.render(20).at(-2) ?? "").slice(2, 3);

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    const first = icon();
    await vi.advanceTimersByTimeAsync(80);
    const second = icon();
    dock.toggle();
    const rendersWhenClosed = ui.renders.count;
    await vi.advanceTimersByTimeAsync(800);

    expect({ first, second, rendersAfterClose: ui.renders.count - rendersWhenClosed }).toEqual({
      first: "⠋",
      second: "⠙",
      rendersAfterClose: 0,
    });
  });

  it("opens on the right at its width without taking the keyboard, framing the PRs above the branch's runs", async () => {
    const ui = fakeUi();
    const view: RunsView = { branch: "main", runs: [{ id: "1", name: "ci", url: "", status: "pass" }] };
    const prs = async () => ({ branch: "main", prs: [{ id: "9", title: "SSO", branch: "main", url: "" }] });
    const dock = new Dock(ui, { ...noPrs, prs, runs: async () => view }, { ...options, width: 40 });

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);

    const [{ options: opened, component }] = ui.opened;
    expect(opened.overlay).toBe(true);
    expect(ui.opened[0].shownWith).toEqual({ anchor: "top-right", width: "40%", nonCapturing: true });
    expect(component.render(20).map(stripVTControlCharacters)).toEqual([
      "╭─ PRs · mine ─────╮",
      "│ ● #9 SSO         │",
      "╰──────────────────╯",
      "╭─ Runs · main ────╮",
      "│ ✓ ci             │",
      "╰──────────────────╯",
    ]);
  });
});
