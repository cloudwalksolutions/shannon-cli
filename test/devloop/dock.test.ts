import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DockUi, RunsDock } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { RunsView } from "../../cmd/agent/extensions/devloop/panel.ts";
import { plain, selection, tagged } from "./themes.ts";

type Component = {
  render(width: number): readonly string[];
  handleInput(data: string): void;
  handleMouse(event: { type: string; button: string }): unknown;
};

type Opened = { options: Record<string, unknown>; component: Component; closed: boolean; focused: boolean };

const keybindings = { matches: (data: string, action: string) => data === action };

function fakeUi(theme = plain) {
  const opened: Opened[] = [];
  const renders = { count: 0 };
  const custom = (factory: (...args: unknown[]) => Component, options: Opened["options"]) =>
    new Promise<void>((resolve) => {
      const entry = { options, closed: false, focused: false } as Opened;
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

describe("RunsDock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops loading once it is closed", async () => {
    const ui = fakeUi();
    let loads = 0;
    const dock = new RunsDock(ui, async (): Promise<RunsView> => ({ branch: `b${++loads}`, runs: [] }), {
      everyMs: 1000,
      width: "35%",
    });

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    dock.toggle();
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ loads, closed: ui.opened[0].closed }).toEqual({ loads: 1, closed: true });
  });

  it("gives the keyboard back to the editor on escape", async () => {
    const ui = fakeUi();
    const dock = new RunsDock(ui, async () => ({ branch: "main", runs: [] }), { everyMs: 1000, width: "35%" });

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

  it("moves the selection with j, k and the arrow keys while focused", async () => {
    const ui = fakeUi(selection);
    const runs = ["ci", "lint", "docs"].map((name) => ({ id: name, name, url: "", status: "pass" as const }));
    const dock = new RunsDock(ui, async () => ({ branch: "main", runs }), { everyMs: 1000, width: "35%" });
    const selected = () => ui.opened[0].component.render(30).find((line) => line.includes("["))?.match(/✓ (\w+)/)?.[1];

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    const seen = [selected()];
    for (const key of ["j", "tui.select.down", "k", "tui.select.up"]) {
      ui.opened[0].component.handleInput(key);
      seen.push(selected());
    }

    expect(seen).toEqual(["ci", "lint", "docs", "lint", "ci"]);
  });

  it("frames itself in the accent color while it has the keyboard", async () => {
    const ui = fakeUi(tagged);
    const dock = new RunsDock(ui, async () => ({ branch: "main", runs: [] }), { everyMs: 1000, width: "35%" });

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    expect(ui.opened[0].component.render(30).at(-1)).toMatch(/^<accent>╰/);
  });

  it("takes the keyboard on a left click and leaves the wheel to the transcript", async () => {
    const ui = fakeUi();
    const dock = new RunsDock(ui, async () => ({ branch: "main", runs: [] }), { everyMs: 1000, width: "35%" });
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
    const dock = new RunsDock(ui, async () => view, { everyMs: 60_000, width: "35%" });
    const icon = () => stripVTControlCharacters(ui.opened[0].component.render(20)[1]).slice(2, 3);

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

  it("opens on the right at its width without taking the keyboard, framing the branch's runs", async () => {
    const ui = fakeUi();
    const view: RunsView = { branch: "main", runs: [{ id: "1", name: "ci", url: "", status: "pass" }] };
    const dock = new RunsDock(ui, async () => view, { everyMs: 1000, width: "40%" });

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);

    const [{ options, component }] = ui.opened;
    expect(options).toMatchObject({
      overlay: true,
      overlayOptions: { anchor: "top-right", width: "40%", nonCapturing: true },
    });
    expect(component.render(16).map(stripVTControlCharacters)).toEqual([
      "╭─ Runs · main ╮",
      "│ ✓ ci         │",
      "╰──────────────╯",
    ]);
  });
});
