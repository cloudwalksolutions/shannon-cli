import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunsView, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsSection } from "../../cmd/agent/extensions/devloop/runs-section.ts";
import { CONFIRM } from "../../cmd/agent/extensions/devloop/section.ts";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { press, run, stubPaint } from "./doubles.ts";

const idle = { focused: false, spin: 0, rows: 8 };

async function openRuns(given: Partial<RunsHost> = {}) {
  const section = new RunsSection(stubPaint, {
    loadRuns: async () => ({ branch: "main", runs: [] }),
    notify: () => {},
    tell: () => {},
    idleMs: 60_000,
    watchMs: 1000,
    tellAgent: toggle(true, () => {}),
    showOutput: () => ({ setText: () => {} }),
    refresh: () => {},
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return section;
}

function spyOutput() {
  const shown: string[] = [];
  const closing = { close: () => {} };
  const showOutput: RunsHost["showOutput"] = (title, text, onClose) => {
    shown.push(`${title}: ${text}`);
    closing.close = onClose;
    return { setText: (newer) => shown.push(newer) };
  };
  return { shown, showOutput, closing };
}

describe("RunsSection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens the chosen run's logs on enter, saying it is loading until they arrive, once for a finished run", async () => {
    const { shown, showOutput } = spyOutput();
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", "fail")] });
    const loadLogs = async (failed: { id: string }) => `logs of ${failed.id}`;
    const section = await openRuns({ loadRuns, loadLogs, showOutput });

    press(section, CONFIRM);
    const atOnce = [...shown];
    await vi.advanceTimersByTimeAsync(5000);

    expect({ atOnce, shown }).toEqual({
      atOnce: ["ci logs: Loading logs…"],
      shown: ["ci logs: Loading logs…", "logs of ci"],
    });
  });

  it("loads a running run's logs again every watch interval until it ends, or until the logs are closed", async () => {
    const loadsUntil = async (end: "the run ends" | "closed") => {
      const { showOutput, closing } = spyOutput();
      let status: Status = "running";
      let loads = 0;
      const signals: AbortSignal[] = [];
      const section = await openRuns({
        loadRuns: async () => ({ branch: "main", runs: [run("ci", status)] }),
        loadLogs: async (_run, signal) => {
          signals.push(signal);
          return `load ${++loads}`;
        },
        showOutput,
        idleMs: 1000,
      });
      press(section, CONFIRM);
      await vi.advanceTimersByTimeAsync(2000);
      const whileRunning = loads;
      if (end === "closed") closing.close();
      else status = "pass";
      await vi.advanceTimersByTimeAsync(10_000);
      return { whileRunning, after: loads - whileRunning, cancelled: signals.at(-1)?.aborted };
    };

    expect([await loadsUntil("the run ends"), await loadsUntil("closed")]).toEqual([
      { whileRunning: 3, after: 1, cancelled: true },
      { whileRunning: 3, after: 0, cancelled: true },
    ]);
  });

  it("opens the chosen run's logs when told to act on it", async () => {
    const { shown, showOutput } = spyOutput();
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", "fail")] });
    const section = await openRuns({ loadRuns, loadLogs: async () => "build failed", showOutput });

    section.actOnChosen();
    await vi.advanceTimersByTimeAsync(0);

    expect(shown).toEqual(["ci logs: Loading logs…", "build failed"]);
  });

  it("says the provider has no logs command on enter, within its rows, until the next move", async () => {
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci"), run("lint"), run("docs")] });
    const section = await openRuns({ loadRuns });

    press(section, CONFIRM);
    const said = section.render(40, { ...idle, rows: 3 });
    section.move(1);

    expect([said, section.render(40, { ...idle, rows: 3 })]).toEqual([
      ["✓ ci", "✓ lint", "This provider has no logs command"],
      ["✓ ci", "✓ lint", "✓ docs"],
    ]);
  });

  it("loads the current branch's runs, then those of the branch it is told to follow, naming it", async () => {
    const asked: (string | undefined)[] = [];
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "b1", runs: [] };
    };
    const section = await openRuns({ loadRuns });

    section.follow("b2");
    await vi.advanceTimersByTimeAsync(250);

    expect({ asked, title: section.title(), badge: section.badge() }).toEqual({
      asked: [undefined, "b2"],
      title: "Runs · b2",
      badge: "tell agent on",
    });
  });

  it("says whether a move went anywhere", async () => {
    const section = await openRuns({ loadRuns: async () => ({ branch: "main", runs: [run("ci"), run("lint")] }) });

    expect([section.move(-1), section.move(1), section.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row", async () => {
    const section = await openRuns({ loadRuns: async () => ({ branch: "main", runs: [run("ci"), run("lint")] }) });
    section.move(1);

    section.toTop();

    expect(section.badge()).toBe("1/2 · tell agent on");
  });

  it("chooses the row clicked", async () => {
    const section = await openRuns({ loadRuns: async () => ({ branch: "main", runs: [run("ci"), run("lint")] }) });
    section.render(40, idle);

    section.chooseRow(1);

    expect(section.badge()).toBe("2/2 · tell agent on");
  });

  it("goes to its last row", async () => {
    const section = await openRuns({ loadRuns: async () => ({ branch: "main", runs: [run("ci"), run("lint")] }) });

    section.toBottom();

    expect(section.badge()).toBe("2/2 · tell agent on");
  });

  it("is busy while any run is running", async () => {
    const withRun = (status: Status) =>
      openRuns({ loadRuns: async () => ({ branch: "main", runs: [run("ci", status)] }) });

    expect([(await withRun("running")).busy(), (await withRun("pass")).busy()]).toEqual([true, false]);
  });

  it("watches nothing on w when the chosen run has already finished", async () => {
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", "pass")] };
    };
    const section = await openRuns({ loadRuns });

    press(section, "w");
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
    const section = await openRuns({ loadRuns });

    press(section, "w");
    await vi.advanceTimersByTimeAsync(3000);
    const whileWatching = loads;
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ whileWatching, afterItEnded: loads }).toEqual({ whileWatching: 5, afterItEnded: 6 });
  });

  it("stops watching the watched run on a second w, loading idly again", async () => {
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", "running")] };
    };
    const section = await openRuns({ loadRuns });
    press(section, "w");
    await vi.advanceTimersByTimeAsync(2000);

    press(section, "w");
    const unmarked = section.render(30, idle);
    await vi.advanceTimersByTimeAsync(0);
    const whenStopped = loads;
    await vi.advanceTimersByTimeAsync(5000);

    expect({ unmarked, loadsAfter: loads - whenStopped }).toEqual({ unmarked: ["⠋ ci"], loadsAfter: 0 });
  });

  it("loads the runs again at once on r, asking its host to refresh", async () => {
    let refreshes = 0;
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => ({ branch: `b${++loads}`, runs: [] });
    const section = await openRuns({ loadRuns, refresh: () => refreshes++ });

    press(section, "r");
    section.refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect({ refreshes, loads }).toEqual({ refreshes: 1, loads: 2 });
  });

  it("waits a moment before following a branch, so passing over PRs loads only the one stopped on", async () => {
    const asked: (string | undefined)[] = [];
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "b1", runs: [] };
    };
    const section = await openRuns({ loadRuns });

    section.follow("b2");
    section.follow("b3");
    await vi.advanceTimersByTimeAsync(249);
    const before = [...asked];
    await vi.advanceTimersByTimeAsync(1);

    expect({ before, asked }).toEqual({ before: [undefined], asked: [undefined, "b3"] });
  });

  it("keeps watching, and loads nothing again, when told to follow the branch it already shows", async () => {
    let loads = 0;
    const loadRuns = async (branch = "main"): Promise<RunsView> => {
      loads++;
      return { branch, runs: [run("ci", "running")] };
    };
    const section = await openRuns({ loadRuns });
    press(section, "w");
    await vi.advanceTimersByTimeAsync(0);
    const before = loads;

    section.follow("main");
    await vi.advanceTimersByTimeAsync(250);

    expect({ loadedAgain: loads - before, row: section.render(30, idle) }).toEqual({
      loadedAgain: 0,
      row: ["⠋ ci · watching"],
    });
  });

  it("stops watching when it follows another branch", async () => {
    let loads = 0;
    const loadRuns = async (branch = "b1"): Promise<RunsView> => {
      loads++;
      return { branch, runs: [{ ...run("ci", "running"), id: branch }] };
    };
    const section = await openRuns({ loadRuns });
    press(section, "w");
    await vi.advanceTimersByTimeAsync(0);

    section.follow("b2");
    await vi.advanceTimersByTimeAsync(250);
    const followed = loads;
    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(followed);
  });

  it("marks the watched run until it ends", async () => {
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status)] });
    const section = await openRuns({ loadRuns });

    press(section, "w");
    const watching = section.render(30, idle);
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);

    expect([watching, section.render(30, idle)]).toEqual([["⠋ ci · watching"], ["✓ ci"]]);
  });

  it("stops watching a run that is no longer listed, saying so, and loads idly again", async () => {
    const notes: [string, string][] = [];
    let listed = [run("ci", "running")];
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: listed };
    };
    const section = await openRuns({ loadRuns, notify: (message, level) => notes.push([message, level]) });
    press(section, "w");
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
      const section = await openRuns({ loadRuns, notify: (message, level) => notes.push([message, level]) });
      press(section, "w");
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
    const saved: boolean[] = [];
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status, "u/1")] });
    const section = await openRuns({
      loadRuns,
      tell: (message) => told.push(message),
      idleMs: 1000,
      tellAgent: toggle(true, (on) => saved.push(on)),
    });
    const failWatched = async () => {
      status = "running";
      await vi.advanceTimersByTimeAsync(1000);
      press(section, "w");
      status = "fail";
      await vi.advanceTimersByTimeAsync(1000);
    };

    await failWatched();
    press(section, "t");
    await failWatched();

    expect({ told, saved, badge: section.badge() }).toEqual({
      told: ["Pipeline run ci failed on main: u/1"],
      saved: [false],
      badge: "1/1 · tell agent off",
    });
  });
});
