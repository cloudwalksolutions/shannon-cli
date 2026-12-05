import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { RunsView, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import {
  type Actions,
  DevloopWindow,
  type TellAgent,
  type WindowOptions,
} from "../../cmd/agent/extensions/devloop/window.ts";
import { keybindings, plain, pr, run, selection, stubActions, tagged } from "./doubles.ts";

const SECTIONS = ["prs", "runs", "tests"] as const;

const options: WindowOptions = {
  idleMs: 60_000,
  watchMs: 1000,
  scopes: ["mine", "all"],
  tellAgent: { tests: true, runs: true },
  onTellAgent: () => {},
};

type Opening = {
  terminalRows?: number;
  theme?: typeof plain;
  actions?: Partial<Actions>;
  options?: Partial<WindowOptions>;
  section?: (typeof SECTIONS)[number];
};

async function openWindow({
  terminalRows = 60,
  theme = plain,
  actions = {},
  options: given = {},
  section = "prs",
}: Opening = {}) {
  const renders = { count: 0 };
  let focused = true;
  const window = new DevloopWindow(
    { requestRender: () => renders.count++, terminal: { rows: terminalRows } },
    theme,
    keybindings,
    { ...stubActions, ...actions },
    { ...options, ...given },
    { resizeTo() {}, handleDockKey: () => false, showOutput() {} },
  );
  window.handle = {
    focus: () => {
      focused = true;
    },
    unfocus: () => {
      focused = false;
    },
    isFocused: () => focused,
  };
  for (let moves = SECTIONS.indexOf(section); moves > 0; moves--) window.nextSection();
  await vi.advanceTimersByTimeAsync(0);
  const line = (text: string, width = 30) =>
    stripVTControlCharacters(window.render(width).find((row) => row.includes(text)) ?? "");
  return { window, renders, line, press: (key: string) => window.handleInput(key) };
}

const twoPrs = async () => ({ currentBranch: "b1", prs: [pr("1"), pr("2")] });

const jest = { name: "jest", command: ["npx", "jest"] };

describe("DevloopWindow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts the keyboard on the PRs, moving their selection with j and k", async () => {
    const { window, press } = await openWindow({ theme: selection, actions: { loadPrs: twoPrs } });
    const selected = () =>
      window
        .render(30)
        .find((row) => row.includes("["))
        ?.match(/#(\d+)/)?.[1];

    const first = selected();
    press("j");
    const second = selected();
    press("k");

    expect([first, second, selected()]).toEqual(["1", "2", "1"]);
  });

  it("shows the chosen PR's runs, loading them as soon as the choice changes", async () => {
    const asked: (string | undefined)[] = [];
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "b1", runs: [] };
    };
    const { line, press } = await openWindow({ actions: { loadPrs: twoPrs, loadRuns } });

    press("j");
    await vi.advanceTimersByTimeAsync(0);

    expect({ last: asked.at(-1), title: line("Runs") }).toEqual({
      last: "b2",
      title: "╭─ Runs · b2 · tell agent ───╮",
    });
  });

  it("shows the current branch's runs when it has no PR, until a PR is chosen", async () => {
    const asked: (string | undefined)[] = [];
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "my-feature", runs: [] };
    };
    const loadPrs = async () => ({ currentBranch: "my-feature", prs: [pr("7", "Theirs", "their-branch")] });
    const { press } = await openWindow({ actions: { loadPrs, loadRuns } });
    const atStart = [...asked];

    press("j");
    await vi.advanceTimersByTimeAsync(0);

    expect({ atStart, afterChoosing: asked.at(-1) }).toEqual({ atStart: [undefined], afterChoosing: "their-branch" });
  });

  it("opens the chosen PR on enter", async () => {
    const opened: string[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("9")] });
    const { press } = await openWindow({ actions: { loadPrs, openPr: (chosen) => opened.push(chosen.id) } });

    press("tui.select.confirm");

    expect(opened).toEqual(["9"]);
  });

  it("switches to the next PR scope on s, wrapping around, and loads it at once", async () => {
    const asked: string[] = [];
    const loadPrs = async (scope: string) => {
      asked.push(scope);
      return { currentBranch: "main", prs: [] };
    };
    const { line, press } = await openWindow({ actions: { loadPrs } });

    press("s");
    await vi.advanceTimersByTimeAsync(0);
    const switched = line("PRs");
    press("s");
    await vi.advanceTimersByTimeAsync(0);

    expect({ asked, switched, back: line("PRs") }).toEqual({
      asked: ["mine", "all", "mine"],
      switched: "╭─ PRs · all ────────────────╮",
      back: "╭─ PRs · mine ───────────────╮",
    });
  });

  it("moves the keyboard to the section clicked, leaving the wheel to the transcript", async () => {
    const { window } = await openWindow({ theme: tagged });
    const accented = () =>
      window
        .render(30)
        .filter((row) => row.includes("╰"))
        .map((row) => row.startsWith("<accent>"));
    const rowBelow = (title: string) => window.render(30).findIndex((row) => row.includes(title)) + 1;
    const click = (y: number) => window.handleMouse({ type: "press", button: "left", x: 5, y, screenX: 0, width: 30 });

    const wheel = window.handleMouse({ type: "wheel", button: "none", x: 5, y: 1, screenX: 0, width: 30 });
    const clicked = click(rowBelow("Runs ·"));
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

  it("fits the terminal's height, scrolling each panel to keep its chosen row in view", async () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1));
    const { window, press } = await openWindow({
      terminalRows: 20,
      theme: selection,
      actions: {
        loadPrs: async () => ({ currentBranch: "b1", prs: many(12).map((id) => pr(id)) }),
        loadRuns: async () => ({ branch: "b1", runs: many(20).map((id) => run(`ci${id}`)) }),
      },
      options: { runners: many(6).map((name) => ({ name: `unit${name}`, command: ["true"] })) },
      section: "runs",
    });
    const rows = () => window.render(30).map(stripVTControlCharacters);
    const chosenRun = () => rows().find((row) => row.includes("["));

    const atStart = rows();
    for (let moves = 0; moves < 9; moves++) press("j");

    expect({
      height: atStart.length,
      firstRuns: atStart.filter((row) => row.includes(" ci")).length,
      tests: atStart.filter((row) => row.includes(" unit")).length,
      scrolledTo: chosenRun(),
    }).toEqual({ height: 18, firstRuns: 4, tests: 4, scrolledTo: "│ [✓ ci10]                   │" });
  });

  it("takes a new click as a click when a drag's release never arrived", async () => {
    const { window } = await openWindow();
    const press = (x: number) => window.handleMouse({ type: "press", button: "left", x, y: 1, screenX: x, width: 30 });

    const dragStart = press(0);

    expect([dragStart, press(5)]).toEqual([{ capture: true }, { focus: true }]);
  });

  it("chooses a run with j, k and the arrow keys", async () => {
    const loadRuns = async () => ({ branch: "main", runs: [run("ci"), run("lint"), run("docs")] });
    const { window, press } = await openWindow({ theme: selection, actions: { loadRuns }, section: "runs" });
    const selected = () =>
      window
        .render(30)
        .find((row) => row.includes("["))
        ?.match(/✓ (\w+)/)?.[1];

    const seen = [selected()];
    for (const key of ["j", "tui.select.down", "k", "tui.select.up"]) {
      press(key);
      seen.push(selected());
    }

    expect(seen).toEqual(["ci", "lint", "docs", "lint", "ci"]);
  });

  it("watches nothing on w when the chosen run has already finished", async () => {
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", "pass")] };
    };
    const { press } = await openWindow({ actions: { loadRuns }, section: "runs" });

    press("w");
    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(1);
  });

  it("watches the chosen running run on w, loading every watch interval until it ends, then idly again", async () => {
    let loads = 0;
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", status)] };
    };
    const { press } = await openWindow({ actions: { loadRuns }, section: "runs" });

    press("w");
    await vi.advanceTimersByTimeAsync(3000);
    const whileWatching = loads;
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ whileWatching, afterItEnded: loads }).toEqual({ whileWatching: 5, afterItEnded: 6 });
  });

  it("stops watching when the runs follow another PR", async () => {
    let loads = 0;
    const loadRuns = async (branch = "b1"): Promise<RunsView> => {
      loads++;
      return { branch, runs: [{ ...run("ci", "running"), id: branch }] };
    };
    const { window, press } = await openWindow({ actions: { loadPrs: twoPrs, loadRuns }, section: "runs" });
    press("w");
    await vi.advanceTimersByTimeAsync(0);
    window.nextSection();
    window.nextSection();

    press("j");
    await vi.advanceTimersByTimeAsync(0);
    const followed = loads;
    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(followed);
  });

  it("marks the watched run until it ends", async () => {
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status)] });
    const { line, press } = await openWindow({ actions: { loadRuns }, section: "runs" });

    press("w");
    const watching = line(" ci");
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);

    expect([watching, line(" ci")]).toEqual(["│ ⠋ ci · watching            │", "│ ✓ ci                       │"]);
  });

  it("stops watching a run that is no longer listed, saying so, and loads idly again", async () => {
    const notes: [string, string][] = [];
    let listed = [run("ci", "running")];
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: listed };
    };
    const notify = (message: string, level: string) => notes.push([message, level]);
    const { press } = await openWindow({ actions: { loadRuns, notify }, section: "runs" });
    press("w");
    listed = [run("deploy", "running")];

    await vi.advanceTimersByTimeAsync(1000);
    const whenDropped = loads;
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ notes, loadsAfter: loads - whenDropped }).toEqual({
      notes: [["Stopped watching ci: it is no longer listed on main", "info"]],
      loadsAfter: 0,
    });
  });

  it("says how a watched run ended, once", async () => {
    const ended = async (end: Status) => {
      const notes: [string, string][] = [];
      let status: Status = "running";
      const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status)] });
      const notify = (message: string, level: string) => notes.push([message, level]);
      const { press } = await openWindow({ actions: { loadRuns, notify }, section: "runs" });
      press("w");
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
    const told: string[] = [];
    const saved: Partial<TellAgent>[] = [];
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status, "u/1")] });
    const { line, press } = await openWindow({
      actions: { loadRuns, tell: (message) => told.push(message) },
      options: { idleMs: 1000, onTellAgent: (tellAgent) => saved.push(tellAgent) },
      section: "runs",
    });
    const failWatched = async () => {
      status = "running";
      await vi.advanceTimersByTimeAsync(1000);
      press("w");
      status = "fail";
      await vi.advanceTimersByTimeAsync(1000);
    };

    await failWatched();
    press("t");
    await failWatched();

    expect({ told, saved, title: line("Runs") }).toEqual({
      told: ["Pipeline run ci failed on main: u/1"],
      saved: [{ runs: false }],
      title: "╭─ Runs · main ──────────────╮",
    });
  });

  it("spins a running run's icon until it is stopped", async () => {
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", "running")] });
    const { window, renders, line } = await openWindow({ actions: { loadRuns } });
    const icon = () => line(" ci", 20).slice(2, 3);

    const first = icon();
    await vi.advanceTimersByTimeAsync(80);
    const second = icon();
    window.stop();
    const rendersWhenStopped = renders.count;
    await vi.advanceTimersByTimeAsync(800);

    expect({ first, second, rendersAfterStop: renders.count - rendersWhenStopped }).toEqual({
      first: "⠋",
      second: "⠙",
      rendersAfterStop: 0,
    });
  });

  it("runs the chosen test runner on enter, spinning until it reports how it went", async () => {
    const runTest = () =>
      new Promise<Result>((resolve) => setTimeout(() => resolve({ status: "pass", output: "", ms: 1200 }), 1000));
    const { line, press } = await openWindow({ actions: { runTest }, options: { runners: [jest] }, section: "tests" });

    press("tui.select.confirm");
    const whileRunning = line("jest", 40);
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileRunning, line("jest", 40)]).toEqual([
      "│ ⠋ jest                               │",
      "│ ✓ jest                          1.2s │",
    ]);
  });

  it("tells the agent about a failed runner, and stops telling it on t, saying so", async () => {
    const told: string[] = [];
    const saved: Partial<TellAgent>[] = [];
    const runTest = async (): Promise<Result> => ({ status: "fail", output: "expected 2 to be 3\n", ms: 10 });
    const { line, press } = await openWindow({
      actions: { runTest, tell: (message) => told.push(message) },
      options: { runners: [jest], onTellAgent: (tellAgent) => saved.push(tellAgent) },
      section: "tests",
    });

    press("r");
    await vi.advanceTimersByTimeAsync(0);
    press("t");
    press("r");
    await vi.advanceTimersByTimeAsync(0);

    expect({ told, saved, title: line("Tests") }).toEqual({
      told: ["Test runner jest failed: npx jest\n\nexpected 2 to be 3"],
      saved: [{ tests: false }],
      title: "╭─ Tests ────────────────────╮",
    });
  });

  it("tells the agent nothing about a runner it stopped, and starts none of the rest of a run-all", async () => {
    const told: string[] = [];
    const started: string[] = [];
    const runTest = (runner: { name: string }, signal: AbortSignal) => {
      started.push(runner.name);
      return new Promise<Result>((resolve) =>
        signal.addEventListener("abort", () => resolve({ status: "fail", output: "terminated", ms: 5 })),
      );
    };
    const runners = ["jest", "go"].map((name) => ({ name, command: [name] }));
    const { window, press } = await openWindow({
      actions: { runTest, tell: (message) => told.push(message) },
      options: { runners },
      section: "tests",
    });
    press("a");

    window.stop();
    await vi.advanceTimersByTimeAsync(0);

    expect({ told, started }).toEqual({ told: [], started: ["jest"] });
  });

  it("ignores a start for a runner that is already running", async () => {
    let starts = 0;
    const runTest = () => {
      starts++;
      return new Promise<Result>(() => {});
    };
    const { press } = await openWindow({ actions: { runTest }, options: { runners: [jest] }, section: "tests" });

    press("r");
    press("r");
    press("tui.select.confirm");
    press("a");

    expect(starts).toBe(1);
  });

  it("stops a runner that is still going when it is stopped", async () => {
    let signal: AbortSignal | undefined;
    const runTest = (_runner: unknown, given: AbortSignal) => {
      signal = given;
      return new Promise<Result>(() => {});
    };
    const { window, press } = await openWindow({
      actions: { runTest },
      options: { runners: [jest] },
      section: "tests",
    });
    press("r");

    window.stop();

    expect(signal?.aborted).toBe(true);
  });

  it("runs every runner on a, one after another", async () => {
    const events: string[] = [];
    const runTest = async (runner: { name: string }): Promise<Result> => {
      events.push(`start ${runner.name}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      events.push(`end ${runner.name}`);
      return { status: "pass", output: "", ms: 100 };
    };
    const runners = ["jest", "go"].map((name) => ({ name, command: [name] }));
    const { press } = await openWindow({ actions: { runTest }, options: { runners }, section: "tests" });

    press("a");
    await vi.advanceTimersByTimeAsync(200);

    expect(events).toEqual(["start jest", "end jest", "start go", "end go"]);
  });
});
