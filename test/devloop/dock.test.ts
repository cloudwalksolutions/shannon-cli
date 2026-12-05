import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dock, type DockOptions } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { Result } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { RunsView } from "../../cmd/agent/extensions/devloop/runs.ts";
import type { Actions } from "../../cmd/agent/extensions/devloop/window.ts";
import { fakeUi, pr, run, stubActions } from "./doubles.ts";

const options: DockOptions = {
  idleMs: 1000,
  watchMs: 1000,
  width: 35,
  onWidth: () => {},
  keys: { toggle: "alt+o", focus: "alt+n", narrower: "alt+,", wider: "alt+.", lazygit: "alt+g" },
  lazygit: () => {},
  scopes: ["mine", "all"],
  tellAgent: { tests: true, runs: true },
  onTellAgent: () => {},
};

async function openDock(
  how: "toggle" | "focus",
  actions: Partial<Actions> = {},
  given: Partial<DockOptions> = {},
  terminalRows?: number,
) {
  const ui = fakeUi(undefined, terminalRows);
  const dock = new Dock(ui, { ...stubActions, ...actions }, { ...options, ...given });
  dock[how]();
  await vi.advanceTimersByTimeAsync(0);
  return { ui, dock, press: (key: string) => ui.opened.at(-1)?.component.handleInput(key) };
}

describe("Dock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops loading once it is closed", async () => {
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => ({ branch: `b${++loads}`, runs: [] });
    const { ui, dock } = await openDock("toggle", { loadRuns });

    dock.toggle();
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ loads, closed: ui.opened[0].closed }).toEqual({ loads: 1, closed: true });
  });

  it("resizes between 20% and 80% of the terminal, reporting each width", async () => {
    const widths: number[] = [];
    const { ui, dock } = await openDock("toggle", {}, { width: 75, onWidth: (width) => widths.push(width) });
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

  it("opens within 20% to 80% even when the width it is given is not", async () => {
    const opensAt = async (width: number) => (await openDock("toggle", {}, { width })).ui.opened[0].shownWith.width;

    expect([await opensAt(500), await opensAt(3), await opensAt(35.5)]).toEqual(["80%", "20%", "36%"]);
  });

  it("resizes by dragging its left border", async () => {
    const widths: number[] = [];
    const { ui } = await openDock("toggle", {}, { onWidth: (width) => widths.push(width) });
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
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => ({ branch: `b${++loads}`, runs: [] });
    const { ui, dock } = await openDock("focus", { loadRuns });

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

  it("answers its own resize, lazygit and close keys while it holds the keyboard", async () => {
    const widths: number[] = [];
    let lazygits = 0;
    const { ui, press } = await openDock(
      "focus",
      {},
      { onWidth: (width) => widths.push(width), lazygit: () => lazygits++ },
    );

    press("\x1b.");
    await vi.advanceTimersByTimeAsync(0);
    press("\x1b,");
    await vi.advanceTimersByTimeAsync(0);
    press("\x1bg");
    press("\x1bo");

    expect({ widths, lazygits, closed: ui.opened.every((entry) => entry.closed) }).toEqual({
      widths: [40, 35],
      lazygits: 1,
      closed: true,
    });
  });

  it("keeps telling the agent turned off with t after it is closed and opened again", async () => {
    const { ui, dock, press } = await openDock("focus");
    press("\x1bn");
    press("\x1bn");
    press("t");

    dock.toggle();
    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);

    const titles = ui.opened
      .at(-1)
      ?.component.render(40)
      .filter((line) => line.includes("╭"));
    expect(titles?.map(stripVTControlCharacters)).toEqual([
      "╭─ PRs · mine ─────────────────────────╮",
      "╭─ Runs · main · tell agent ───────────╮",
      "╭─ Tests ──────────────────────────────╮",
    ]);
  });

  it("gives the keyboard back to the editor on escape", async () => {
    const { ui, press } = await openDock("focus");

    const focusedFirst = ui.opened[0].focused;
    press("tui.select.cancel");

    expect({ focusedFirst, focusedAfter: ui.opened[0].focused, closed: ui.opened[0].closed }).toEqual({
      focusedFirst: true,
      focusedAfter: false,
      closed: false,
    });
  });

  it("keeps a failed runner's newest output on screen in a short terminal", async () => {
    const output = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");
    const runTest = async (): Promise<Result> => ({ status: "fail", output, ms: 10 });
    const { ui, press } = await openDock("focus", { runTest }, { runners: [{ name: "jest", command: ["jest"] }] }, 20);
    press("\x1bn");
    press("\x1bn");
    press("r");
    await vi.advanceTimersByTimeAsync(0);

    ui.opened[0].component.handleInput("tui.select.confirm");

    const shown = ui.opened.at(-1)?.component.render(30).map(stripVTControlCharacters) ?? [];
    expect({ height: shown.length, newest: shown.at(-2) }).toEqual({
      height: 16,
      newest: "│ line 100                   │",
    });
  });

  it("moves to the tests on its focus key, showing a failed runner's output on enter, until escape", async () => {
    const runTest = async (): Promise<Result> => ({
      status: "fail",
      output: "FAIL fail.test.js\nexpected 2 to be 3\n",
      ms: 10,
    });
    const { ui, press } = await openDock("focus", { runTest }, { runners: [{ name: "jest", command: ["jest"] }] });
    press("\x1bn");
    press("\x1bn");
    press("r");
    await vi.advanceTimersByTimeAsync(0);

    ui.opened[0].component.handleInput("tui.select.confirm");
    const output = ui.opened.at(-1);
    const shown = output?.component.render(30).map(stripVTControlCharacters);
    output?.component.handleInput("tui.select.cancel");

    expect({ shown, closed: output?.closed, dockOpen: !ui.opened[0].closed }).toEqual({
      shown: [
        "╭─ jest output ──────────────╮",
        "│ FAIL fail.test.js          │",
        "│ expected 2 to be 3         │",
        "╰────────────────────────────╯",
      ],
      closed: true,
      dockOpen: true,
    });
  });

  it("opens on the right at its width without taking the keyboard, framing the PRs over the branch's runs over the tests", async () => {
    const actions = {
      loadPrs: async () => ({ currentBranch: "main", prs: [pr("9", "SSO", "main")] }),
      loadRuns: async () => ({ branch: "main", runs: [run("ci")] }),
    };
    const { ui } = await openDock("toggle", actions, { width: 40 });

    const [{ options: opened, shownWith, focused, component }] = ui.opened;
    expect({ overlay: opened.overlay, shownWith, focused }).toEqual({
      overlay: true,
      shownWith: { anchor: "top-right", width: "40%", nonCapturing: true },
      focused: false,
    });
    expect(component.render(50).map(stripVTControlCharacters)).toEqual([
      "╭─ PRs · mine ───────────────────────────────────╮",
      "│ ● #9 SSO                                       │",
      "╰────────────────────────────────────────────────╯",
      "╭─ Runs · main · tell agent ─────────────────────╮",
      "│ ✓ ci                                           │",
      "╰────────────────────────────────────────────────╯",
      "╭─ Tests · tell agent ───────────────────────────╮",
      "│ No test runners: add .pi/test-runners.json     │",
      "╰────────────────────────────────────────────────╯",
    ]);
  });
});
