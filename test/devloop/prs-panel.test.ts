import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIRM } from "../../cmd/agent/extensions/devloop/panel.ts";
import { pr, press } from "./doubles.ts";
import { openPrs } from "./panels.ts";

describe("PrsPanel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("names no branch until a PR is chosen, then the chosen PR's branch as soon as the choice changes", async () => {
    const chosen: (string | undefined)[] = [];
    const loadPrs = async () => ({ currentBranch: "my-feature", prs: [pr("1"), pr("2")] });
    const panel = await openPrs({ loadPrs, onChosen: (branch) => chosen.push(branch) });

    panel.move(1);

    expect(chosen).toEqual([undefined, "b2"]);
  });

  it("marks the PR whose runs are shown once one is chosen, while the keyboard is elsewhere", async () => {
    const panel = await openPrs({ loadPrs: async () => ({ currentBranch: "main", prs: [pr("1"), pr("2")] }) });
    const unfocused = { focused: false, spin: 0, rows: 8 };
    const before = panel.render(40, unfocused);

    panel.move(1);

    expect([before, panel.render(40, unfocused)]).toEqual([
      ["  #1 t1", "  #2 t2"],
      ["  #1 t1", "› #2 t2"],
    ]);
  });

  it("names no branch for a move that goes nowhere", async () => {
    const chosen: (string | undefined)[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("1")] });
    const panel = await openPrs({ loadPrs, onChosen: (branch) => chosen.push(branch) });

    panel.move(1);

    expect(chosen).toEqual([undefined]);
  });

  it("says whether a move went anywhere", async () => {
    const panel = await openPrs({ loadPrs: async () => ({ currentBranch: "main", prs: [pr("1"), pr("2")] }) });

    expect([panel.move(-1), panel.move(1), panel.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row, naming that PR's branch", async () => {
    const chosen: (string | undefined)[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("1"), pr("2")] });
    const panel = await openPrs({ loadPrs, onChosen: (branch) => chosen.push(branch) });
    panel.move(1);

    panel.toTop();

    expect({ at: panel.badge(), named: chosen.at(-1) }).toEqual({ at: "1/2", named: "b1" });
  });

  it("chooses the row clicked, naming that PR's branch", async () => {
    const chosen: (string | undefined)[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("1"), pr("2")] });
    const panel = await openPrs({ loadPrs, onChosen: (branch) => chosen.push(branch) });
    panel.render(40, { focused: false, spin: 0, rows: 8 });

    panel.chooseRow(1);

    expect({ at: panel.badge(), named: chosen.at(-1) }).toEqual({ at: "2/2", named: "b2" });
  });

  it("goes to its last row, naming that PR's branch", async () => {
    const chosen: (string | undefined)[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("1"), pr("2")] });
    const panel = await openPrs({ loadPrs, onChosen: (branch) => chosen.push(branch) });

    panel.toBottom();

    expect({ at: panel.badge(), named: chosen.at(-1) }).toEqual({ at: "2/2", named: "b2" });
  });

  it("says which PR of how many is chosen, and nothing while there are none", async () => {
    const some = await openPrs({ loadPrs: async () => ({ currentBranch: "main", prs: [pr("1"), pr("2"), pr("3")] }) });
    const none = await openPrs();

    some.move(1);

    expect([some.badge(), none.badge()]).toEqual(["2/3", ""]);
  });

  it("opens the chosen PR on enter", async () => {
    const opened: string[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("9")] });
    const panel = await openPrs({ loadPrs, openPr: (chosen) => opened.push(chosen.id) });

    press(panel, CONFIRM);

    expect(opened).toEqual(["9"]);
  });

  it("opens the chosen PR when told to act on it", async () => {
    const opened: string[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("9")] });
    const panel = await openPrs({ loadPrs, openPr: (chosen) => opened.push(chosen.id) });

    panel.actOnChosen();

    expect(opened).toEqual(["9"]);
  });

  it("switches to the next PR scope on s, wrapping around, and loads it at once", async () => {
    const asked: string[] = [];
    const loadPrs = async (scope: string) => {
      asked.push(scope);
      return { currentBranch: "main", prs: [] };
    };
    const panel = await openPrs({ loadPrs });

    press(panel, "s");
    await vi.advanceTimersByTimeAsync(0);
    const switched = panel.title();
    press(panel, "s");
    await vi.advanceTimersByTimeAsync(0);

    expect({ asked, switched, back: panel.title() }).toEqual({
      asked: ["mine", "all", "mine"],
      switched: "PRs · all",
      back: "PRs · mine",
    });
  });

  it("loads the PRs again at once on r, asking its host to refresh", async () => {
    let refreshes = 0;
    let loads = 0;
    const loadPrs = async () => ({ currentBranch: `b${++loads}`, prs: [] });
    const panel = await openPrs({ loadPrs, refresh: () => refreshes++ });

    press(panel, "r");
    panel.refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect({ refreshes, loads }).toEqual({ refreshes: 1, loads: 2 });
  });

  it("stops loading once it is stopped", async () => {
    let loads = 0;
    const loadPrs = async () => ({ currentBranch: `b${++loads}`, prs: [] });
    const panel = await openPrs({ loadPrs, idleMs: 1000 });

    panel.stop();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(loads).toBe(1);
  });
});
