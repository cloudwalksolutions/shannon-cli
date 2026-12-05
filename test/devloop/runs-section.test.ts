import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunsView, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsSection } from "../../cmd/agent/extensions/devloop/runs-section.ts";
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
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return section;
}

describe("RunsSection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("loads the current branch's runs, then those of the branch it is told to follow, naming it", async () => {
    const asked: (string | undefined)[] = [];
    const loadRuns = async (branch?: string) => {
      asked.push(branch);
      return { branch: branch ?? "b1", runs: [] };
    };
    const section = await openRuns({ loadRuns });

    section.follow("b2");
    await vi.advanceTimersByTimeAsync(0);

    expect({ asked, title: section.title() }).toEqual({ asked: [undefined, "b2"], title: "Runs · b2 · tell agent" });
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
    await vi.advanceTimersByTimeAsync(0);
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

    expect({ told, saved, title: section.title() }).toEqual({
      told: ["Pipeline run ci failed on main: u/1"],
      saved: [false],
      title: "Runs · main",
    });
  });
});
