import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dock, type DockUi } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { RunsView } from "../../cmd/agent/extensions/devloop/panel.ts";
import type { Result } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import type { TellAgent } from "../../cmd/agent/extensions/devloop/window.ts";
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
  watchMs: 1000,
  width: 35,
  onWidth: () => {},
  keys: { toggle: "alt+o", focus: "alt+n", narrower: "alt+,", wider: "alt+.", lazygit: "alt+g" },
  lazygit: () => {},
  scopes: ["mine", "all"],
  tellAgent: { tests: true, runs: true },
  onTellAgent: () => {},
};

const noPrs = {
  prs: async () => ({ branch: "main", prs: [] }),
  open: () => {},
  run: async () => ({ status: "pass" as const, output: "", ms: 0 }),
  tell: () => {},
  notify: () => {},
};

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
      (options.onHandle as ((handle: unknown) => void) | undefined)?.({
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

  it("answers its own resize, lazygit and close keys while it holds the keyboard", async () => {
    const ui = fakeUi();
    const widths: number[] = [];
    let lazygits = 0;
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, {
      ...options,
      onWidth: (width) => widths.push(width),
      lazygit: () => lazygits++,
    });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);

    ui.opened.at(-1)?.component.handleInput("\x1b.");
    await vi.advanceTimersByTimeAsync(0);
    ui.opened.at(-1)?.component.handleInput("\x1b,");
    await vi.advanceTimersByTimeAsync(0);
    ui.opened.at(-1)?.component.handleInput("\x1bg");
    ui.opened.at(-1)?.component.handleInput("\x1bo");

    expect({ widths, lazygits, closed: ui.opened.every((entry) => entry.closed) }).toEqual({
      widths: [40, 35],
      lazygits: 1,
      closed: true,
    });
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
      title: "╭─ Runs · b2 · tell agent ───╮",
    });
  });

  it("opens the chosen PR on enter", async () => {
    const ui = fakeUi();
    const opened: string[] = [];
    const prs = async () => ({ branch: "main", prs: [{ id: "9", title: "SSO", branch: "b9", url: "" }] });
    const runs = async () => ({ branch: "main", runs: [] });
    const dock = new Dock(ui, { ...noPrs, prs, runs, open: (pr) => opened.push(pr.id) }, options);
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
    const rowBelow = (title: string) => component.render(30).findIndex((line) => line.includes(title)) + 1;

    component.handleMouse({ type: "press", button: "left", x: 5, y: rowBelow("Runs ·") });
    const onRuns = accented();
    component.handleMouse({ type: "press", button: "left", x: 5, y: rowBelow("Tests") });
    const onTests = accented();
    component.handleMouse({ type: "press", button: "left", x: 5, y: 1 });

    expect([onRuns, onTests, accented()]).toEqual([
      [false, true, false],
      [false, false, true],
      [true, false, false],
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

  it("watches nothing on w when the chosen run has already finished", async () => {
    const ui = fakeUi();
    let loads = 0;
    const runs = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [{ id: "1", name: "ci", url: "", status: "pass" }] };
    };
    const dock = new Dock(ui, { ...noPrs, runs }, { ...options, everyMs: 60_000, watchMs: 1000 });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");

    ui.opened[0].component.handleInput("w");
    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(1);
  });

  it("watches the chosen running run on w, loading every watch interval until it ends, then idly again", async () => {
    const ui = fakeUi();
    let loads = 0;
    let status: Status = "running";
    const runs = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [{ id: "1", name: "ci", url: "", status }] };
    };
    const dock = new Dock(ui, { ...noPrs, runs }, { ...options, everyMs: 60_000, watchMs: 1000 });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");

    ui.opened[0].component.handleInput("w");
    await vi.advanceTimersByTimeAsync(3000);
    const whileWatching = loads;
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ whileWatching, afterItEnded: loads }).toEqual({ whileWatching: 5, afterItEnded: 6 });
  });

  it("stops watching when the runs follow another PR", async () => {
    const ui = fakeUi();
    const prs = async () => ({ branch: "b1", prs: ["1", "2"].map((id) => ({ id, title: `t${id}`, branch: `b${id}`, url: "" })) });
    let loads = 0;
    const runs = async (branch?: string): Promise<RunsView> => {
      loads++;
      return { branch: branch ?? "b1", runs: [{ id: branch ?? "b1", name: "ci", url: "", status: "running" }] };
    };
    const dock = new Dock(ui, { ...noPrs, prs, runs }, { ...options, everyMs: 60_000, watchMs: 1000 });
    const component = () => ui.opened[0].component;
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    component().handleInput("\x1bn");
    component().handleInput("w");
    await vi.advanceTimersByTimeAsync(0);
    component().handleInput("\x1bn");
    component().handleInput("\x1bn");

    component().handleInput("j");
    await vi.advanceTimersByTimeAsync(0);
    const followed = loads;
    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(followed);
  });

  it("marks the watched run until it ends", async () => {
    const ui = fakeUi();
    let status: Status = "running";
    const runs = async (): Promise<RunsView> => ({ branch: "main", runs: [{ id: "1", name: "ci", url: "", status }] });
    const dock = new Dock(ui, { ...noPrs, runs }, options);
    const ci = () => stripVTControlCharacters(ui.opened[0].component.render(30).find((line) => line.includes(" ci")) ?? "");
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");

    ui.opened[0].component.handleInput("w");
    const watching = ci();
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);

    expect([watching, ci()]).toEqual(["│ ⠋ ci · watching            │", "│ ✓ ci                       │"]);
  });

  it("says how a watched run ended, once", async () => {
    const ended = async (end: Status) => {
      const ui = fakeUi();
      const notes: [string, string][] = [];
      let status: Status = "running";
      const runs = async (): Promise<RunsView> => ({ branch: "main", runs: [{ id: "1", name: "ci", url: "", status }] });
      const notify = (message: string, level: string) => notes.push([message, level]);
      const dock = new Dock(ui, { ...noPrs, runs, notify }, options);
      dock.focus();
      await vi.advanceTimersByTimeAsync(0);
      ui.opened[0].component.handleInput("\x1bn");
      ui.opened[0].component.handleInput("w");
      status = end;
      await vi.advanceTimersByTimeAsync(3000);
      return notes;
    };

    expect([await ended("pass"), await ended("fail"), await ended("skipped")]).toEqual([
      [["Run ci passed on main", "info"]],
      [["Run ci failed on main", "error"]],
      [["Run ci was skipped on main", "info"]],
    ]);
  });

  it("tells the agent about a failed watched run, and stops telling it on t, saying so", async () => {
    const ui = fakeUi();
    const told: string[] = [];
    const saved: TellAgent[] = [];
    let status: Status = "running";
    const runs = async (): Promise<RunsView> => ({ branch: "main", runs: [{ id: "1", name: "ci", url: "u/1", status }] });
    const feeds = { ...noPrs, runs, tell: (message: string) => told.push(message) };
    const dock = new Dock(ui, feeds, { ...options, onTellAgent: (tellAgent) => saved.push(tellAgent) });
    const component = () => ui.opened[0].component;
    const failWatched = async () => {
      status = "running";
      await vi.advanceTimersByTimeAsync(1000);
      component().handleInput("w");
      status = "fail";
      await vi.advanceTimersByTimeAsync(1000);
    };
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    component().handleInput("\x1bn");

    await failWatched();
    component().handleInput("t");
    await failWatched();

    expect({
      told,
      saved,
      title: stripVTControlCharacters(component().render(30).find((line) => line.includes("Runs")) ?? ""),
    }).toEqual({
      told: ["Pipeline run ci failed on main: u/1"],
      saved: [{ tests: true, runs: false }],
      title: "╭─ Runs · main ──────────────╮",
    });
  });

  it("frames the section that has the keyboard in the accent color", async () => {
    const ui = fakeUi(tagged);
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, options);

    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    const bottoms = ui.opened[0].component.render(30).filter((line) => line.includes("╰"));

    expect(bottoms.map((line) => line.startsWith("<accent>"))).toEqual([true, false, false]);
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
    const icon = () =>
      stripVTControlCharacters(ui.opened[0].component.render(20).find((line) => line.includes(" ci")) ?? "").slice(2, 3);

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

  it("runs the chosen test runner on enter, spinning until it reports how it went", async () => {
    const ui = fakeUi();
    const run = () =>
      new Promise<Result>((resolve) => setTimeout(() => resolve({ status: "pass", output: "", ms: 1200 }), 1000));
    const runners = [{ name: "jest", command: ["npx", "jest"] }];
    const dock = new Dock(ui, { ...noPrs, run, runs: async () => ({ branch: "main", runs: [] }) }, { ...options, runners });
    const jest = () => stripVTControlCharacters(ui.opened[0].component.render(40).find((line) => line.includes("jest")) ?? "");
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");
    ui.opened[0].component.handleInput("\x1bn");

    ui.opened[0].component.handleInput("tui.select.confirm");
    const whileRunning = jest();
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, jest()]).toEqual([
      "│ ⠋ jest                               │",
      "│ ✓ jest                          1.2s │",
    ]);
  });

  it("tells the agent about a failed runner, and stops telling it on t, saying so", async () => {
    const ui = fakeUi();
    const told: string[] = [];
    const saved: TellAgent[] = [];
    const run = async (): Promise<Result> => ({ status: "fail", output: "expected 2 to be 3\n", ms: 10 });
    const runners = [{ name: "jest", command: ["npx", "jest"] }];
    const feeds = { ...noPrs, run, tell: (message: string) => told.push(message), runs: async () => ({ branch: "main", runs: [] }) };
    const dock = new Dock(ui, feeds, { ...options, runners, onTellAgent: (tellAgent) => saved.push(tellAgent) });
    const component = () => ui.opened[0].component;
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    component().handleInput("\x1bn");
    component().handleInput("\x1bn");

    component().handleInput("r");
    await vi.advanceTimersByTimeAsync(0);
    component().handleInput("t");
    component().handleInput("r");
    await vi.advanceTimersByTimeAsync(0);

    expect({
      told,
      saved,
      title: stripVTControlCharacters(component().render(30).find((line) => line.includes("Tests")) ?? ""),
    }).toEqual({
      told: ["Test runner jest failed: npx jest\n\nexpected 2 to be 3"],
      saved: [{ tests: false, runs: true }],
      title: "╭─ Tests ────────────────────╮",
    });
  });

  it("shows a failed runner's output on enter, until escape", async () => {
    const ui = fakeUi();
    const run = async (): Promise<Result> => ({ status: "fail", output: "FAIL fail.test.js\nexpected 2 to be 3\n", ms: 10 });
    const runners = [{ name: "jest", command: ["jest"] }];
    const dock = new Dock(ui, { ...noPrs, run, runs: async () => ({ branch: "main", runs: [] }) }, { ...options, runners });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");
    ui.opened[0].component.handleInput("\x1bn");
    ui.opened[0].component.handleInput("r");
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

  it("stops a runner that is still going when it closes", async () => {
    const ui = fakeUi();
    let signal: AbortSignal | undefined;
    const run = (_runner: unknown, given: AbortSignal) => {
      signal = given;
      return new Promise<Result>(() => {});
    };
    const runners = [{ name: "jest", command: ["jest"] }];
    const dock = new Dock(ui, { ...noPrs, run, runs: async () => ({ branch: "main", runs: [] }) }, { ...options, runners });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");
    ui.opened[0].component.handleInput("\x1bn");
    ui.opened[0].component.handleInput("r");

    dock.close();

    expect(signal?.aborted).toBe(true);
  });

  it("runs every runner on a, one after another", async () => {
    const ui = fakeUi();
    const events: string[] = [];
    const run = async (runner: { name: string }): Promise<Result> => {
      events.push(`start ${runner.name}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      events.push(`end ${runner.name}`);
      return { status: "pass", output: "", ms: 100 };
    };
    const runners = ["jest", "go"].map((name) => ({ name, command: [name] }));
    const dock = new Dock(ui, { ...noPrs, run, runs: async () => ({ branch: "main", runs: [] }) }, { ...options, runners });
    dock.focus();
    await vi.advanceTimersByTimeAsync(0);
    ui.opened[0].component.handleInput("\x1bn");
    ui.opened[0].component.handleInput("\x1bn");

    ui.opened[0].component.handleInput("a");
    await vi.advanceTimersByTimeAsync(200);

    expect(events).toEqual(["start jest", "end jest", "start go", "end go"]);
  });

  it("frames the test runners below the runs, saying how to add them when there are none", async () => {
    const ui = fakeUi();
    const dock = new Dock(ui, { ...noPrs, runs: async () => ({ branch: "main", runs: [] }) }, options);

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);

    expect(ui.opened[0].component.render(50).slice(-3).map(stripVTControlCharacters)).toEqual([
      "╭─ Tests · tell agent ───────────────────────────╮",
      "│ No test runners: add .pi/test-runners.json     │",
      "╰────────────────────────────────────────────────╯",
    ]);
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
    expect(component.render(20).slice(0, 6).map(stripVTControlCharacters)).toEqual([
      "╭─ PRs · mine ─────╮",
      "│ ● #9 SSO         │",
      "╰──────────────────╯",
      "╭─ Runs · main ... ╮",
      "│ ✓ ci             │",
      "╰──────────────────╯",
    ]);
  });
});
