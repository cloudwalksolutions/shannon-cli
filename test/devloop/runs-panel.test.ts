import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Run, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import { RUNS_KEYS } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { idle, press, run } from "./doubles.ts";
import { openRuns, type RunsGiven, type RunsView, runsOnMain } from "./panels.ts";

function spyOutput() {
  const shown: string[] = [];
  const closing = { close: () => {} };
  const showOutput: RunsGiven["showOutput"] = (title, text, onClose) => {
    shown.push(`${title}: ${text}`);
    closing.close = onClose;
    return { setText: (newer) => shown.push(newer) };
  };
  return { shown, showOutput, closing };
}

describe("RunsPanel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens the chosen run's logs, saying it is loading until they arrive, once for a finished run", async () => {
    const { shown, showOutput } = spyOutput();
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", "fail")] });
    const loadLogs = async (failed: { id: string }) => `logs of ${failed.id}`;
    const panel = await openRuns({ loadRuns, loadLogs, showOutput });

    press(panel, RUNS_KEYS.logs);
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
      const panel = await openRuns({
        loadRuns: async () => ({ branch: "main", runs: [run("ci", status)] }),
        loadLogs: async (_run, signal) => {
          signals.push(signal);
          return `load ${++loads}`;
        },
        showOutput,
        idleMs: 1000,
      });
      press(panel, RUNS_KEYS.logs);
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

  it("keeps the logs it has when loading them again fails, saying why under them, and says only why when it has none", async () => {
    const { shown, showOutput } = spyOutput();
    const loads: (() => string)[] = [
      () => {
        throw new Error("run 7 has no logs yet");
      },
      () => "compiled in 4s",
      () => {
        throw new Error("gh: timed out");
      },
    ];
    const panel = await openRuns({
      loadRuns: runsOnMain(run("ci", "running")),
      loadLogs: async () => (loads.shift() ?? (() => "compiled in 4s"))(),
      showOutput,
    });

    press(panel, RUNS_KEYS.logs);
    await vi.advanceTimersByTimeAsync(2000);

    expect(shown.slice(1, 4)).toEqual([
      "run 7 has no logs yet",
      "compiled in 4s",
      "compiled in 4s\n\nCouldn't load the logs again: gh: timed out",
    ]);
  });

  it("goes on loading the logs opened last when an earlier log view is closed", async () => {
    const closes: (() => void)[] = [];
    let loads = 0;
    const panel = await openRuns({
      loadRuns: runsOnMain(run("ci", "running")),
      loadLogs: async () => `load ${++loads}`,
      showOutput: (_title, _text, onClose) => {
        closes.push(onClose);
        return { setText: () => {} };
      },
    });
    press(panel, RUNS_KEYS.logs);
    press(panel, RUNS_KEYS.logs);
    await vi.advanceTimersByTimeAsync(0);
    const whenBothWereOpen = loads;

    closes[0]();
    await vi.advanceTimersByTimeAsync(3000);

    expect(loads - whenBothWereOpen).toBe(3);
  });

  it("opens the chosen run's logs when it is double-clicked", async () => {
    const { shown, showOutput } = spyOutput();
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", "fail")] });
    const panel = await openRuns({ loadRuns, loadLogs: async () => "build failed", showOutput });

    panel.doubleClicked();
    await vi.advanceTimersByTimeAsync(0);

    expect(shown).toEqual(["ci logs: Loading logs…", "build failed"]);
  });

  it("says the provider has no logs command when asked for logs, within its rows, until the next move", async () => {
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci"), run("lint"), run("docs")] });
    const panel = await openRuns({ loadRuns });

    press(panel, RUNS_KEYS.logs);
    const said = panel.render(40, { ...idle, rows: 3 });
    panel.move(1);

    expect([said, panel.render(40, { ...idle, rows: 3 })]).toEqual([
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
    const panel = await openRuns({ loadRuns });

    panel.follow("b2");
    await vi.advanceTimersByTimeAsync(250);

    expect({ asked, title: panel.title(), badge: panel.badge() }).toEqual({
      asked: [undefined, "b2"],
      title: "Runs · b2",
      badge: "tell agent on",
    });
  });

  it("chooses among its runs: the last, the first, and the one clicked", async () => {
    const panel = await openRuns({ loadRuns: runsOnMain(run("ci"), run("lint"), run("docs")) });
    const chosenOnce = (choose: () => unknown) => {
      choose();
      return Number.parseInt(panel.badge(), 10);
    };
    const chosen = [() => panel.toBottom(), () => panel.toTop(), () => panel.chooseRow(1)].map(chosenOnce);

    expect(chosen).toEqual([3, 1, 2]);
  });

  it("is busy while any run is running", async () => {
    const withRun = (status: Status) =>
      openRuns({ loadRuns: async () => ({ branch: "main", runs: [run("ci", status)] }) });

    expect([(await withRun("running")).busy(), (await withRun("pass")).busy()]).toEqual([true, false]);
  });

  it("watches nothing when the chosen run has already finished", async () => {
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", "pass")] };
    };
    const panel = await openRuns({ loadRuns });

    press(panel, RUNS_KEYS.watch);
    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(1);
  });

  it("watches the chosen running run, loading every watch interval until it ends, then idly again", async () => {
    let loads = 0;
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", status)] };
    };
    const panel = await openRuns({ loadRuns });

    press(panel, RUNS_KEYS.watch);
    await vi.advanceTimersByTimeAsync(3000);
    const whileWatching = loads;
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ whileWatching, afterItEnded: loads }).toEqual({ whileWatching: 5, afterItEnded: 6 });
  });

  it("stops watching the watched run when asked to watch it again, loading idly again", async () => {
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: [run("ci", "running")] };
    };
    const panel = await openRuns({ loadRuns });
    press(panel, RUNS_KEYS.watch);
    await vi.advanceTimersByTimeAsync(2000);

    press(panel, RUNS_KEYS.watch);
    const unmarked = panel.render(30, idle);
    await vi.advanceTimersByTimeAsync(0);
    const whenStopped = loads;
    await vi.advanceTimersByTimeAsync(5000);

    expect({ unmarked, loadsAfter: loads - whenStopped }).toEqual({ unmarked: ["⠋ ci"], loadsAfter: 0 });
  });

  it("loads the runs again at once when told to reload", async () => {
    let loads = 0;
    const panel = await openRuns({ loadRuns: async () => ({ branch: `b${++loads}`, runs: [] }) });

    panel.reload();
    await vi.advanceTimersByTimeAsync(0);

    expect(loads).toBe(2);
  });

  it("waits a moment before following a branch, so passing over PRs loads only the one stopped on", async () => {
    const asked: (string | undefined)[] = [];
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "b1", runs: [] };
    };
    const panel = await openRuns({ loadRuns });

    panel.follow("b2");
    panel.follow("b3");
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
    const panel = await openRuns({ loadRuns });
    press(panel, RUNS_KEYS.watch);
    await vi.advanceTimersByTimeAsync(0);
    const before = loads;

    panel.follow("main");
    await vi.advanceTimersByTimeAsync(250);

    expect({ loadedAgain: loads - before, row: panel.render(30, idle) }).toEqual({
      loadedAgain: 0,
      row: ["⠋ ci · watching"],
    });
  });

  it("goes on loading the branch it was told to follow after another branch is checked out", async () => {
    const asked: (string | undefined)[] = [];
    let checkedOut = "main";
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? checkedOut, runs: [] };
    };
    const panel = await openRuns({ loadRuns, idleMs: 1000 });
    panel.follow("main");
    await vi.advanceTimersByTimeAsync(250);

    checkedOut = "feature";
    await vi.advanceTimersByTimeAsync(1000);

    expect(asked.at(-1)).toBe("main");
  });

  it("goes on watching a run on its branch after it follows another, saying how it ended there and marking nothing here", async () => {
    const notes: string[] = [];
    let onMain: Status = "running";
    const loadRuns = async (branch = "main"): Promise<RunsView> => ({
      branch,
      runs: [run("ci", branch === "main" ? onMain : "running")],
    });
    const panel = await openRuns({ loadRuns, notify: (message) => notes.push(message) });
    press(panel, RUNS_KEYS.watch);

    panel.follow("feature");
    await vi.advanceTimersByTimeAsync(250);
    const shownMeanwhile = { title: panel.title(), rows: panel.render(30, idle) };
    onMain = "fail";
    await vi.advanceTimersByTimeAsync(1000);

    expect({ shownMeanwhile, notes }).toEqual({
      shownMeanwhile: { title: "Runs · feature", rows: ["⠋ ci"] },
      notes: ["Run ci failed on main"],
    });
  });

  it("goes on watching a run on its branch after another branch is checked out, and on through a load of it that fails", async () => {
    const notes: string[] = [];
    let checkedOut = "main";
    let main: RunsView = { branch: "main", runs: [run("ci", "running")] };
    const loadRuns = async (branch = checkedOut): Promise<RunsView> =>
      branch === "main" ? main : { branch, runs: [run("lint", "pass")] };
    const panel = await openRuns({ loadRuns, notify: (message) => notes.push(message) });
    press(panel, RUNS_KEYS.watch);

    checkedOut = "feature";
    main = { branch: "main", error: "gh: timed out" };
    await vi.advanceTimersByTimeAsync(1000);
    const afterTheFailedLoad = [...notes];
    main = { branch: "main", runs: [run("ci", "pass")] };
    await vi.advanceTimersByTimeAsync(1000);

    expect({ title: panel.title(), afterTheFailedLoad, notes }).toEqual({
      title: "Runs · feature",
      afterTheFailedLoad: [],
      notes: ["Run ci passed on main"],
    });
  });

  it("marks the watched run until it ends", async () => {
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status)] });
    const panel = await openRuns({ loadRuns });

    press(panel, RUNS_KEYS.watch);
    const watching = panel.render(30, idle);
    status = "pass";
    await vi.advanceTimersByTimeAsync(1000);

    expect([watching, panel.render(30, idle)]).toEqual([["⠋ ci · watching"], ["✓ ci"]]);
  });

  it("stops watching a run that is no longer listed, saying so, and loads idly again", async () => {
    const notes: [string, string][] = [];
    let listed = [run("ci", "running")];
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: listed };
    };
    const panel = await openRuns({ loadRuns, notify: (message, level) => notes.push([message, level]) });
    press(panel, RUNS_KEYS.watch);
    listed = [run("deploy", "running")];

    await vi.advanceTimersByTimeAsync(1000);
    const whenDropped = loads;
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ notes, loadsAfter: loads - whenDropped }).toEqual({
      notes: [["Stopped watching ci: it is no longer listed on main", "info"]],
      loadsAfter: 0,
    });
  });

  it("stops watching a run that is no longer listed, saying why, when looking it up fails, and loads idly again", async () => {
    const notes: [string, string][] = [];
    let listed = [run("ci", "running")];
    let loads = 0;
    const loadRuns = async (): Promise<RunsView> => {
      loads++;
      return { branch: "main", runs: listed };
    };
    const lookUpRun = async (): Promise<Run> => {
      throw new Error("run 7 not found");
    };
    const notify = (message: string, level: string) => notes.push([message, level]);
    const panel = await openRuns({ loadRuns, lookUpRun, notify });
    press(panel, RUNS_KEYS.watch);
    listed = [run("deploy", "running")];

    await vi.advanceTimersByTimeAsync(1000);
    const whenDropped = loads;
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ notes, loadsAfter: loads - whenDropped }).toEqual({
      notes: [["Stopped watching ci on main: run 7 not found", "info"]],
      loadsAfter: 0,
    });
  });

  it("follows a watched run that is no longer listed by looking it up, to its end, telling the agent when it failed", async () => {
    const notes: string[] = [];
    const told: string[] = [];
    let listed = [run("ci", "running", "u/1")];
    let lookedUp: Status = "running";
    const panel = await openRuns({
      loadRuns: async () => ({ branch: "main", runs: listed }),
      lookUpRun: async () => run("ci", lookedUp, "u/1"),
      notify: (message) => notes.push(message),
      tell: (message) => told.push(message),
    });
    press(panel, RUNS_KEYS.watch);
    listed = [run("deploy", "running")];

    await vi.advanceTimersByTimeAsync(3000);
    const whileRunning = [...notes];
    lookedUp = "fail";
    await vi.advanceTimersByTimeAsync(1000);

    expect({ whileRunning, notes, told }).toEqual({
      whileRunning: [],
      notes: ["Run ci failed on main"],
      told: ["Pipeline run ci failed on main: u/1"],
    });
  });

  it("looks up a watched run only when its branch's list leaves it out, on whichever branch it is watched", async () => {
    const lookedUp: string[] = [];
    let mainLists = [run("ci", "running")];
    const loadRuns = async (branch = "main"): Promise<RunsView> =>
      branch === "main" ? { branch, runs: mainLists } : { branch, runs: [] };
    const panel = await openRuns({
      loadRuns,
      lookUpRun: async (watched) => {
        lookedUp.push(watched.id);
        return run("ci", "running");
      },
    });
    press(panel, RUNS_KEYS.watch);
    await vi.advanceTimersByTimeAsync(1000);
    const whileListed = [...lookedUp];

    panel.follow("feature");
    mainLists = [];
    await vi.advanceTimersByTimeAsync(1000);

    expect({ whileListed, afterwards: lookedUp.length > 0 }).toEqual({ whileListed: [], afterwards: true });
  });

  it("cancels looking up a watched run once it is stopped", async () => {
    const signals: AbortSignal[] = [];
    let listed = [run("ci", "running")];
    const panel = await openRuns({
      loadRuns: async () => ({ branch: "main", runs: listed }),
      lookUpRun: (_watched, signal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    });
    press(panel, RUNS_KEYS.watch);
    listed = [];
    await vi.advanceTimersByTimeAsync(1000);

    panel.stop();

    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  });

  it("says how a watched run ended, once", async () => {
    const ended = async (end: Status) => {
      const notes: [string, string][] = [];
      let status: Status = "running";
      const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status)] });
      const panel = await openRuns({ loadRuns, notify: (message, level) => notes.push([message, level]) });
      press(panel, RUNS_KEYS.watch);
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

  it("goes on watching a run when another is watched too, saying how each ended", async () => {
    const notes: string[] = [];
    const statuses: Record<string, Status> = { ci: "running", deploy: "running" };
    const loadRuns = async (): Promise<RunsView> => ({
      branch: "main",
      runs: [run("ci", statuses.ci), run("deploy", statuses.deploy)],
    });
    const panel = await openRuns({ loadRuns, notify: (message) => notes.push(message) });
    press(panel, RUNS_KEYS.watch);
    panel.move(1);
    press(panel, RUNS_KEYS.watch);
    const bothMarked = panel.render(30, idle);

    statuses.ci = "pass";
    await vi.advanceTimersByTimeAsync(1000);
    statuses.deploy = "fail";
    await vi.advanceTimersByTimeAsync(3000);

    expect({ bothMarked, notes }).toEqual({
      bothMarked: ["⠋ ci · watching", "⠋ deploy · watching"],
      notes: ["Run ci passed on main", "Run deploy failed on main"],
    });
  });

  it("tells the agent about a failed watched run, and stops telling it when that is turned off, saying so", async () => {
    const told: string[] = [];
    const saved: boolean[] = [];
    let status: Status = "running";
    const loadRuns = async (): Promise<RunsView> => ({ branch: "main", runs: [run("ci", status, "u/1")] });
    const panel = await openRuns({
      loadRuns,
      tell: (message) => told.push(message),
      idleMs: 1000,
      rememberTelling: (on) => saved.push(on),
    });
    const failWatched = async () => {
      status = "running";
      await vi.advanceTimersByTimeAsync(1000);
      press(panel, RUNS_KEYS.watch);
      status = "fail";
      await vi.advanceTimersByTimeAsync(1000);
    };

    await failWatched();
    press(panel, RUNS_KEYS.tellAgent);
    await failWatched();

    expect({ told, saved, badge: panel.badge() }).toEqual({
      told: ["Pipeline run ci failed on main: u/1"],
      saved: [false],
      badge: "1/1 · tell agent off",
    });
  });

  it("keeps its runs on screen when a later load fails, saying what failed under them", async () => {
    let failing = false;
    const loadRuns = async (): Promise<RunsView> =>
      failing ? { branch: "main", error: "gh: timed out" } : { branch: "main", runs: [run("ci", "pass")] };
    const panel = await openRuns({ loadRuns, idleMs: 1000 });

    failing = true;
    await vi.advanceTimersByTimeAsync(1000);

    expect(panel.render(30, idle)).toEqual(["✓ ci", "gh: timed out"]);
  });

  it("shows only what failed, not the runs of the branch it showed before, when the branch it follows next cannot be loaded", async () => {
    const loadRuns = async (branch = "main"): Promise<RunsView> =>
      branch === "main" ? { branch, runs: [run("ci", "pass")] } : { branch, error: "gh: timed out" };
    const panel = await openRuns({ loadRuns });

    panel.follow("feature");
    await vi.advanceTimersByTimeAsync(250);

    expect({ title: panel.title(), rows: panel.render(30, idle) }).toEqual({
      title: "Runs · feature",
      rows: ["gh: timed out"],
    });
  });

  it("goes on loading a running run's logs after a load of the runs fails", async () => {
    const { showOutput } = spyOutput();
    let failing = false;
    let logLoads = 0;
    const panel = await openRuns({
      loadRuns: async () =>
        failing ? { branch: "main", error: "gh: timed out" } : { branch: "main", runs: [run("ci", "running")] },
      loadLogs: async () => `load ${++logLoads}`,
      showOutput,
      idleMs: 1000,
    });
    press(panel, RUNS_KEYS.logs);

    failing = true;
    await vi.advanceTimersByTimeAsync(1000);
    const whenTheRunsFailed = logLoads;
    await vi.advanceTimersByTimeAsync(3000);

    expect(logLoads - whenTheRunsFailed).toBe(3);
  });

  it("stops loading a running run's logs once it is stopped", async () => {
    const { showOutput } = spyOutput();
    let logLoads = 0;
    const panel = await openRuns({
      loadRuns: runsOnMain(run("ci", "running")),
      loadLogs: async () => `load ${++logLoads}`,
      showOutput,
    });
    press(panel, RUNS_KEYS.logs);
    await vi.advanceTimersByTimeAsync(1000);
    const whenStopped = logLoads;

    panel.stop();
    await vi.advanceTimersByTimeAsync(5000);

    expect(logLoads - whenStopped).toBe(0);
  });

  it("sums itself up as how the followed branch's run went", async () => {
    const panel = await openRuns({ loadRuns: runsOnMain(run("ci", "pass")) });

    expect(panel.summary()).toBe("Runs ✓ main");
  });

  it("sums itself up as failed when any workflow's newest run failed, whichever is listed first", async () => {
    const panel = await openRuns({ loadRuns: runsOnMain(run("lint", "pass"), run("ci", "fail")) });

    expect(panel.summary()).toBe("Runs ✗ main");
  });

  it("leaves a workflow's older runs out of its summing up", async () => {
    const olderFailure = { ...run("ci", "fail"), id: "ci before the fix" };
    const panel = await openRuns({ loadRuns: runsOnMain(run("ci", "pass"), olderFailure) });

    expect(panel.summary()).toBe("Runs ✓ main");
  });

  it("sums itself up with no mark for a branch that has no runs", async () => {
    const panel = await openRuns({ loadRuns: runsOnMain() });

    expect(panel.summary()).toBe("Runs · main");
  });
});
