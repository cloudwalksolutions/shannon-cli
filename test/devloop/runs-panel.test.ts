import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Run, RunsView, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import { RUNS_KEYS } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { TELLING_MARK } from "../../cmd/agent/extensions/devloop/status-row.ts";
import { idle, press, pressAndSettle, run, spyTellingPrompts } from "./doubles.ts";
import { listRunsOnMain, openRuns, spyOutput, spyReports } from "./panels.ts";

describe("the runs panel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  describe("a run's logs", () => {
    it("opens the chosen run's logs, saying it is loading until they arrive, once for a finished run", async () => {
      const { shown, writes, showOutput } = spyOutput();
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", "fail")],
      });
      const readLogs = async (failed: { id: string }) => `logs of ${failed.id}`;
      const panel = await openRuns({ listRuns, readLogs, showOutput });

      press(panel, RUNS_KEYS.logs);
      const atOnce = [...writes];
      await vi.advanceTimersByTimeAsync(5000);

      expect({ title: shown[0][0], atOnce, writes }).toEqual({
        title: "ci logs",
        atOnce: ["Loading logs…"],
        writes: ["Loading logs…", "logs of ci"],
      });
    });

    it("tells the agent a run's logs with t", async () => {
      const { reports, told } = spyReports(false, spyTellingPrompts().prompts);
      const { showOutput, tellFromView } = spyOutput();
      const report = "ci logs:\nexpected 2 to be 3";
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", "fail")],
      });
      const panel = await openRuns({ listRuns, showOutput, reports });
      press(panel, RUNS_KEYS.logs);

      tellFromView(report);
      await vi.advanceTimersByTimeAsync(0);

      expect(told).toEqual([report]);
    });

    it("loads a running run's logs again every watch interval until it ends, or until the logs are closed", async () => {
      const loadsUntil = async (end: "the run ends" | "closed") => {
        const { showOutput, close } = spyOutput();
        let status: Status = "running";
        let loads = 0;
        const signals: (AbortSignal | undefined)[] = [];
        const panel = await openRuns({
          listRuns: async () => ({ branch: "main", items: [run("ci", status)] }),
          readLogs: async (_run, signal) => {
            signals.push(signal);
            return `load ${++loads}`;
          },
          showOutput,
          idleMs: 1000,
        });
        press(panel, RUNS_KEYS.logs);
        await vi.advanceTimersByTimeAsync(2000);
        const whileRunning = loads;
        if (end === "closed") close();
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
      const { writes, showOutput } = spyOutput();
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
        listRuns: listRunsOnMain(run("ci", "running")),
        readLogs: async () => (loads.shift() ?? (() => "compiled in 4s"))(),
        showOutput,
      });

      press(panel, RUNS_KEYS.logs);
      await vi.advanceTimersByTimeAsync(2000);

      expect(writes.slice(1, 4)).toEqual([
        "run 7 has no logs yet",
        "compiled in 4s",
        "compiled in 4s\n\nCouldn't load the logs again: gh: timed out",
      ]);
    });

    it("goes on loading the logs opened last when an earlier log view is closed", async () => {
      const closes: (() => void)[] = [];
      let loads = 0;
      const panel = await openRuns({
        listRuns: listRunsOnMain(run("ci", "running")),
        readLogs: async () => `load ${++loads}`,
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
      const { writes, showOutput } = spyOutput();
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", "fail")],
      });
      const panel = await openRuns({ listRuns, readLogs: async () => "build failed", showOutput });

      panel.handleDoubleClick();
      await vi.advanceTimersByTimeAsync(0);

      expect(writes).toEqual(["Loading logs…", "build failed"]);
    });

    it("goes on loading a running run's logs after a load of the runs fails", async () => {
      const { showOutput } = spyOutput();
      let failing = false;
      let logLoads = 0;
      const panel = await openRuns({
        listRuns: async () =>
          failing
            ? { branch: "main", error: "gh: timed out" }
            : { branch: "main", items: [run("ci", "running")] },
        readLogs: async () => `load ${++logLoads}`,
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
        listRuns: listRunsOnMain(run("ci", "running")),
        readLogs: async () => `load ${++logLoads}`,
        showOutput,
      });
      press(panel, RUNS_KEYS.logs);
      await vi.advanceTimersByTimeAsync(1000);
      const whenStopped = logLoads;

      panel.close();
      await vi.advanceTimersByTimeAsync(5000);

      expect(logLoads - whenStopped).toBe(0);
    });
  });

  describe("the chosen run", () => {
    it("opens the chosen run's page in the browser, saying why when it cannot, and that a run has no page when its provider gives none", async () => {
      const opened: string[] = [];
      const openInBrowser = async (url: string) => {
        opened.push(url);
        return opened.length > 1 ? "Couldn't open the browser: no display" : undefined;
      };
      const panel = await openRuns({
        listRuns: listRunsOnMain({ ...run("ci"), url: "https://ci/1" }, run("lint")),
        openInBrowser,
      });

      press(panel, RUNS_KEYS.open);
      await vi.advanceTimersByTimeAsync(0);
      const firstNote = panel.render(60, idle).at(-1);
      press(panel, RUNS_KEYS.open);
      await vi.advanceTimersByTimeAsync(0);
      const failed = panel.render(60, idle).at(-1);
      panel.move(1);
      press(panel, RUNS_KEYS.open);
      await vi.advanceTimersByTimeAsync(0);

      expect({ opened, firstNote, failed, noPage: panel.render(60, idle).at(-1) }).toEqual({
        opened: ["https://ci/1", "https://ci/1"],
        firstNote: expect.stringContaining("lint"),
        failed: "Couldn't open the browser: no display",
        noPage: "lint has no page to open",
      });
    });

    it("chooses among its runs: the last, the first, and the one clicked", async () => {
      const panel = await openRuns({
        listRuns: listRunsOnMain(run("ci"), run("lint"), run("docs")),
      });
      const chooseAndRead = (choose: () => unknown) => {
        choose();
        return Number.parseInt(panel.badge(), 10);
      };
      const chosen = [
        () => panel.moveToBottom(),
        () => panel.moveToTop(),
        () => panel.chooseRow(1),
      ].map(chooseAndRead);

      expect(chosen).toEqual([3, 1, 2]);
    });

    it("tells the agent about the chosen run with t", async () => {
      const { prompts, asked } = spyTellingPrompts();
      const { reports, told } = spyReports(false, prompts);
      const panel = await openRuns({
        listRuns: listRunsOnMain(run("ci", "running", "u/1")),
        reports,
      });

      await pressAndSettle(panel, RUNS_KEYS.tellAgent);

      expect({ asked, told }).toEqual({
        asked: ["Pipeline run ci is running on main: u/1"],
        told: ["Pipeline run ci is running on main: u/1"],
      });
    });
  });

  describe("loading its runs", () => {
    it("checks a running run often until it ends", async () => {
      let status: Status = "running";
      let lists = 0;
      await openRuns({
        listRuns: async () => {
          lists++;
          return { branch: "main", items: [run("ci", status)] };
        },
        idleMs: 60_000,
        watchMs: 1000,
      });

      await vi.advanceTimersByTimeAsync(3000);
      const whileRunning = lists;
      status = "pass";
      await vi.advanceTimersByTimeAsync(1000);
      const atEnd = lists;
      await vi.advanceTimersByTimeAsync(5000);

      expect({ whileRunning, afterEnd: lists - atEnd }).toEqual({ whileRunning: 4, afterEnd: 0 });
    });

    it("loads the runs of the branch the pipeline takes as its default, naming it", async () => {
      const asked: (string | undefined)[] = [];
      const listRuns = async (branch?: string) => {
        asked.push(branch);
        return { branch: branch ?? "trunk", items: [] };
      };
      const panel = await openRuns({ listRuns });

      expect({ asked, title: panel.title() }).toEqual({
        asked: [undefined],
        title: "Runs · trunk",
      });
    });

    it("is busy while any run is running", async () => {
      const openWithRun = (status: Status) =>
        openRuns({ listRuns: async () => ({ branch: "main", items: [run("ci", status)] }) });

      expect([
        (await openWithRun("running")).isBusy(),
        (await openWithRun("pass")).isBusy(),
      ]).toEqual([true, false]);
    });

    it("loads the runs again at once when told to reload", async () => {
      let loads = 0;
      const panel = await openRuns({
        listRuns: async () => ({ branch: `b${++loads}`, items: [] }),
      });

      panel.refresh();
      await vi.advanceTimersByTimeAsync(0);

      expect(loads).toBe(2);
    });

    it("keeps its runs on screen when a later load fails, saying what failed under them", async () => {
      let failing = false;
      const listRuns = async (): Promise<RunsView> =>
        failing
          ? { branch: "main", error: "gh: timed out" }
          : { branch: "main", items: [run("ci", "pass")] };
      const panel = await openRuns({ listRuns, idleMs: 1000 });

      failing = true;
      await vi.advanceTimersByTimeAsync(1000);

      expect(panel.render(30, idle)).toEqual(["✓ ci", "gh: timed out"]);
    });
  });

  describe("watching a run", () => {
    it("watches nothing when the chosen run has already finished", async () => {
      let loads = 0;
      const listRuns = async (): Promise<RunsView> => {
        loads++;
        return { branch: "main", items: [run("ci", "pass")] };
      };
      const panel = await openRuns({ listRuns });

      press(panel, RUNS_KEYS.watch);
      await vi.advanceTimersByTimeAsync(5000);

      expect(loads).toBe(1);
    });

    it("watches the chosen running run, loading every watch interval until it ends, then idly again", async () => {
      let loads = 0;
      let status: Status = "running";
      const listRuns = async (): Promise<RunsView> => {
        loads++;
        return { branch: "main", items: [run("ci", status)] };
      };
      const panel = await openRuns({ listRuns });

      press(panel, RUNS_KEYS.watch);
      await vi.advanceTimersByTimeAsync(3000);
      const whileWatching = loads;
      status = "pass";
      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(10_000);

      expect({ whileWatching, afterItEnded: loads }).toEqual({ whileWatching: 5, afterItEnded: 6 });
    });

    it("stops watching the watched run when asked to watch it again", async () => {
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", "running")],
      });
      const panel = await openRuns({ listRuns });
      press(panel, RUNS_KEYS.watch);
      await vi.advanceTimersByTimeAsync(2000);

      press(panel, RUNS_KEYS.watch);

      expect(panel.render(30, idle)).toEqual(["⠋ ci"]);
    });

    it("goes on watching a run on its branch after another branch is checked out, and on through a load of it that fails", async () => {
      const notes: string[] = [];
      let checkedOut = "main";
      let main: RunsView = { branch: "main", items: [run("ci", "running")] };
      const listRuns = async (branch = checkedOut): Promise<RunsView> =>
        branch === "main" ? main : { branch, items: [run("lint", "pass")] };
      const panel = await openRuns({ listRuns, notify: (message) => notes.push(message) });
      press(panel, RUNS_KEYS.watch);

      checkedOut = "feature";
      main = { branch: "main", error: "gh: timed out" };
      await vi.advanceTimersByTimeAsync(1000);
      const afterTheFailedLoad = [...notes];
      main = { branch: "main", items: [run("ci", "pass")] };
      await vi.advanceTimersByTimeAsync(1000);

      expect({ title: panel.title(), afterTheFailedLoad, notes }).toEqual({
        title: "Runs · feature",
        afterTheFailedLoad: [],
        notes: ["Run ci passed on main"],
      });
    });

    it("marks the watched run until it ends", async () => {
      let status: Status = "running";
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", status)],
      });
      const panel = await openRuns({ listRuns });

      press(panel, RUNS_KEYS.watch);
      const watching = panel.render(30, idle);
      status = "pass";
      await vi.advanceTimersByTimeAsync(1000);

      expect([watching, panel.render(30, idle)]).toEqual([["⠋ ci · watching"], ["✓ ci"]]);
    });

    it("says how a watched run ended, once", async () => {
      const ended = async (end: Status) => {
        const notes: [string, string][] = [];
        let status: Status = "running";
        const listRuns = async (): Promise<RunsView> => ({
          branch: "main",
          items: [run("ci", status)],
        });
        const panel = await openRuns({
          listRuns,
          notify: (message, level) => notes.push([message, level]),
        });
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
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", statuses.ci), run("deploy", statuses.deploy)],
      });
      const panel = await openRuns({ listRuns, notify: (message) => notes.push(message) });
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

    it("watches and marks a run with T, then tells the agent how it ended", async () => {
      const { reports, told } = spyReports(false);
      let status: Status = "running";
      const listRuns = async (): Promise<RunsView> => ({
        branch: "main",
        items: [run("ci", status, "u/1")],
      });
      const panel = await openRuns({ listRuns, reports, idleMs: 1000 });

      press(panel, RUNS_KEYS.autoTell);
      const watching = panel.render(40, idle).at(-1);
      status = "fail";
      await vi.advanceTimersByTimeAsync(1000);

      expect({ watching, told }).toEqual({
        watching: expect.stringMatching(new RegExp(`ci ${TELLING_MARK}.*watching`)),
        told: ["Pipeline run ci failed on main: u/1"],
      });
    });
  });

  describe("a watched run that is no longer listed", () => {
    it("stops watching a run that is no longer listed, saying so, and loads idly again", async () => {
      const notes: [string, string][] = [];
      let listed = [run("ci", "running")];
      let loads = 0;
      const listRuns = async (): Promise<RunsView> => {
        loads++;
        return { branch: "main", items: listed };
      };
      const panel = await openRuns({
        listRuns,
        notify: (message, level) => notes.push([message, level]),
      });
      press(panel, RUNS_KEYS.watch);
      listed = [run("deploy", "pass")];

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
      const listRuns = async (): Promise<RunsView> => {
        loads++;
        return { branch: "main", items: listed };
      };
      const lookUp = async (): Promise<Run> => {
        throw new Error("run 7 not found");
      };
      const notify = (message: string, level: string) => notes.push([message, level]);
      const panel = await openRuns({ listRuns, lookUp, notify });
      press(panel, RUNS_KEYS.watch);
      listed = [run("deploy", "pass")];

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
      const { reports, told } = spyReports();
      let listed = [run("ci", "running", "u/1")];
      let lookedUp: Status = "running";
      const panel = await openRuns({
        listRuns: async () => ({ branch: "main", items: listed }),
        lookUp: async () => run("ci", lookedUp, "u/1"),
        notify: (message) => notes.push(message),
        reports,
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

    it("looks up a watched run only once its branch's list leaves it out", async () => {
      const lookedUp: string[] = [];
      let mainLists = [run("ci", "running")];
      const listRuns = async (branch = "main"): Promise<RunsView> =>
        branch === "main" ? { branch, items: mainLists } : { branch, items: [] };
      const panel = await openRuns({
        listRuns,
        lookUp: async (watched) => {
          lookedUp.push(watched.id);
          return run("ci", "running");
        },
      });
      press(panel, RUNS_KEYS.watch);
      await vi.advanceTimersByTimeAsync(1000);
      const whileListed = [...lookedUp];

      mainLists = [];
      await vi.advanceTimersByTimeAsync(1000);

      expect({ whileListed, afterwards: lookedUp.length > 0 }).toEqual({
        whileListed: [],
        afterwards: true,
      });
    });

    it("cancels looking up a watched run once it is stopped", async () => {
      const signals: (AbortSignal | undefined)[] = [];
      let listed = [run("ci", "running")];
      const panel = await openRuns({
        listRuns: async () => ({ branch: "main", items: listed }),
        lookUp: (_watched, signal) => {
          signals.push(signal);
          return new Promise(() => {});
        },
      });
      press(panel, RUNS_KEYS.watch);
      listed = [];
      await vi.advanceTimersByTimeAsync(1000);

      panel.close();

      expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
    });
  });

  describe("its summary", () => {
    it("sums itself up as how the followed branch's run went", async () => {
      const panel = await openRuns({ listRuns: listRunsOnMain(run("ci", "pass")) });

      expect(panel.summary()).toBe("Runs ✓ main");
    });

    it("sums itself up as failed when any workflow's newest run failed, whichever is listed first", async () => {
      const panel = await openRuns({
        listRuns: listRunsOnMain(run("lint", "pass"), run("ci", "fail")),
      });

      expect(panel.summary()).toBe("Runs ✗ main");
    });

    it("leaves a workflow's older runs out of its summing up", async () => {
      const olderFailure = { ...run("ci", "fail"), id: "ci before the fix" };
      const panel = await openRuns({ listRuns: listRunsOnMain(run("ci", "pass"), olderFailure) });

      expect(panel.summary()).toBe("Runs ✓ main");
    });

    it("sums itself up with no mark for a branch that has no runs", async () => {
      const panel = await openRuns({ listRuns: listRunsOnMain() });

      expect(panel.summary()).toBe("Runs · main");
    });
  });
});
