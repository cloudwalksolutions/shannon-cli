import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRS_KEYS } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { RunsView, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import { TELLING_MARK } from "../../cmd/agent/extensions/devloop/status-row.ts";
import {
  decliningPrompts,
  idle,
  pr,
  press,
  pressAndSettle,
  run,
  spyTellingPrompts,
  stubPrompts,
} from "./doubles.ts";
import { listPrsOnMain, openPrs, spyOutput, spyReports } from "./panels.ts";

const rejectingScopes = (reason: string) => ({
  findNext: () => "mine",
  resolveName: () => "mine",
  add: () => reason,
  change: () => reason,
  remove: () => reason,
  listSearches: () => [],
});

const runsOf =
  (byBranch: Record<string, RunsView["items"] | string>) =>
  async (branch?: string): Promise<RunsView> => {
    const runs = byBranch[branch ?? ""];
    return typeof runs === "string"
      ? { branch: branch ?? "", error: runs }
      : { branch: branch ?? "", items: runs };
  };

describe("the PRs panel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  describe("a PR's runs", () => {
    it("shows a PR's runs under it once it is expanded, and hides them and stops loading them once it is collapsed", async () => {
      const asked: (string | undefined)[] = [];
      const listRuns = async (branch?: string) => {
        asked.push(branch);
        return runsOf({ b2: [run("ci", "fail"), run("lint")] })(branch);
      };
      const panel = await openPrs({
        list: listPrsOnMain(pr("1"), pr("2")),
        listRuns,
        idleMs: 1000,
      });
      panel.move(1);

      await pressAndSettle(panel, PRS_KEYS.expand);
      const expanded = panel.render(40, idle);
      await pressAndSettle(panel, PRS_KEYS.expand);
      const loadsWhenCollapsed = asked.length;
      await vi.advanceTimersByTimeAsync(5000);

      expect({
        expanded,
        collapsed: panel.render(40, idle),
        loadedAgain: asked.length - loadsWhenCollapsed,
      }).toEqual({
        expanded: ["  #1 t1", "  #2 t2", "    ✗ ci", "    ✓ lint"],
        collapsed: ["  #1 t1", "  #2 t2"],
        loadedAgain: 0,
      });
    });

    it("says under a PR why its runs could not be loaded, or that it has none", async () => {
      const panel = await openPrs({
        list: listPrsOnMain(pr("1"), pr("2")),
        listRuns: runsOf({ b1: "gh: timed out", b2: [] }),
      });

      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);
      panel.moveToBottom();
      await pressAndSettle(panel, PRS_KEYS.expand);

      expect(panel.render(40, idle)).toEqual([
        "  #1 t1",
        "    gh: timed out",
        "  #2 t2",
        "    No runs for b2",
      ]);
    });

    it("watches a running run under a PR, marking it, and says how it ended and tells the agent when it failed", async () => {
      const notes: string[] = [];
      let status: Status = "running";
      const panel = await openPrs({
        list: listPrsOnMain(pr("1")),
        listRuns: async (branch = "") => ({
          branch,
          items: [{ ...run("ci", status), url: "u/7" }],
        }),
        notify: (message) => notes.push(message),
        watchMs: 1000,
      });
      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);
      panel.move(1);

      await pressAndSettle(panel, PRS_KEYS.watch);
      const watching = panel.render(40, idle).at(-1);
      status = "fail";
      await vi.advanceTimersByTimeAsync(1000);

      expect({ watching, notes, busy: panel.isBusy() }).toEqual({
        watching: "    ⠋ ci · watching",
        notes: ["Run ci failed on b1"],
        busy: false,
      });
    });

    it("tells the agent about a run under a PR with t, not about the PR", async () => {
      const { prompts, asked } = spyTellingPrompts();
      const { reports, told } = spyReports(false, prompts);
      const panel = await openPrs({
        list: listPrsOnMain(pr("1")),
        listRuns: async (branch = "") => ({
          branch,
          items: [{ ...run("ci", "fail"), url: "u/7" }],
        }),
        reports,
      });
      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);

      await pressAndSettle(panel, PRS_KEYS.tellAgent);
      panel.move(1);
      await pressAndSettle(panel, PRS_KEYS.tellAgent);

      expect({ asked, told }).toEqual({
        asked: ["Pipeline run ci failed on b1: u/7"],
        told: ["Pipeline run ci failed on b1: u/7"],
      });
    });

    it("tells the agent a PR run's logs with t", async () => {
      const { reports, told } = spyReports(false, spyTellingPrompts().prompts);
      const { showOutput, tellFromView } = spyOutput();
      const report = "ci logs:\nexpected 2 to be 3";
      const panel = await openPrs({
        list: listPrsOnMain(pr("1")),
        listRuns: async (branch = "") => ({ branch, items: [run("ci", "fail")] }),
        reports,
        showOutput,
      });
      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);
      panel.move(1);
      await pressAndSettle(panel, PRS_KEYS.logs);

      tellFromView(report);
      await vi.advanceTimersByTimeAsync(0);

      expect(told).toEqual([report]);
    });

    it("watches and marks a run under a PR with T, not the PR", async () => {
      const { reports, remembered } = spyReports(false);
      const panel = await openPrs({
        list: listPrsOnMain(pr("1")),
        listRuns: async (branch = "") => ({ branch, items: [run("ci", "running")] }),
        reports,
      });
      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);

      press(panel, PRS_KEYS.autoTell);
      panel.move(1);
      press(panel, PRS_KEYS.autoTell);

      expect({ remembered, row: panel.render(40, idle).at(-1) }).toEqual({
        remembered: [["ci", true]],
        row: expect.stringMatching(new RegExp(`ci ${TELLING_MARK}.*watching`)),
      });
    });
  });

  describe("renaming a PR", () => {
    it("asks before renaming a PR, and declining changes nothing", async () => {
      const renamed: string[] = [];
      const asked: string[] = [];
      let lists = 0;
      const listOnce = listPrsOnMain(pr("9"));
      const panel = await openPrs({
        list: async () => {
          lists++;
          return listOnce();
        },
        rename: async (_chosen, title) => void renamed.push(title),
        prompts: {
          ...decliningPrompts,
          askText: async () => "Better title",
          confirm: async (question) => Boolean(asked.push(question)) && false,
        },
      });

      await pressAndSettle(panel, PRS_KEYS.rename);

      expect({ renamed, asked, lists }).toEqual({
        renamed: [],
        asked: [expect.stringContaining("#9")],
        lists: 1,
      });
    });

    it("renames nothing on a run under a PR", async () => {
      const renamed: string[] = [];
      const panel = await openPrs({
        list: listPrsOnMain(pr("9")),
        listRuns: async (branch = "") => ({ branch, items: [run("ci")] }),
        rename: async (_chosen, title) => void renamed.push(title),
        prompts: stubPrompts("Better title"),
      });
      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);
      panel.move(1);

      await pressAndSettle(panel, PRS_KEYS.rename);

      expect(renamed).toEqual([]);
    });

    it("says why a PR rename failed", async () => {
      const panel = await openPrs({
        list: listPrsOnMain(pr("9")),
        rename: async () => "gh: not logged in",
        prompts: stubPrompts("Better title"),
      });

      await pressAndSettle(panel, PRS_KEYS.rename);

      expect(panel.render(40, idle).at(-1)).toContain("gh: not logged in");
    });

    it("renames the chosen PR and lists the PRs again", async () => {
      const renamed: string[][] = [];
      let lists = 0;
      const listOnce = listPrsOnMain(pr("9"));
      const panel = await openPrs({
        list: async () => {
          lists++;
          return listOnce();
        },
        rename: async (chosen, title) => void renamed.push([chosen.id, title]),
        prompts: stubPrompts("Better title"),
      });

      await pressAndSettle(panel, PRS_KEYS.rename);

      expect({ renamed, lists }).toEqual({ renamed: [["9", "Better title"]], lists: 2 });
    });
  });

  describe("moving among its rows", () => {
    it("says whether a move went anywhere", async () => {
      const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")) });

      expect([panel.move(-1), panel.move(1), panel.move(1)]).toEqual([false, true, false]);
    });

    it("goes to its first row, its last, and the one clicked", async () => {
      const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")) });
      panel.render(40, idle);

      panel.moveToBottom();
      const last = panel.badge();
      panel.moveToTop();
      const first = panel.badge();
      panel.chooseRow(1);

      expect([last, first, panel.badge()]).toEqual(["2/2", "1/2", "2/2"]);
    });

    it("says which PR of how many is chosen, and nothing while there are none", async () => {
      const some = await openPrs({ list: listPrsOnMain(pr("1"), pr("2"), pr("3")) });
      const none = await openPrs();

      some.move(1);

      expect([some.badge(), none.badge()]).toEqual(["2/3", ""]);
    });
  });

  describe("opening a PR or a run", () => {
    it("says why a PR could not be opened", async () => {
      const panel = await openPrs({
        list: listPrsOnMain(pr("9")),
        open: async () => "Couldn't open PR #9: no browser",
      });

      await pressAndSettle(panel, PRS_KEYS.open);

      expect(panel.render(40, idle).at(-1)).toContain("no browser");
    });

    it("opens the PR or the run chosen, and shows a run's logs, never a PR's", async () => {
      const opened: string[] = [];
      const logsOf: string[] = [];
      const panel = await openPrs({
        list: listPrsOnMain(pr("9")),
        open: async (chosen) => void opened.push(`pr ${chosen.id}`),
        openInBrowser: async (url) => void opened.push(url),
        listRuns: runsOf({ b9: [{ ...run("ci"), url: "https://ci/9" }] }),
        readLogs: async (chosen) => {
          logsOf.push(chosen.name);
          return "";
        },
      });

      await pressAndSettle(panel, PRS_KEYS.logs);
      await pressAndSettle(panel, PRS_KEYS.open);
      await pressAndSettle(panel, PRS_KEYS.expand);
      panel.render(40, idle);
      panel.move(1);
      await pressAndSettle(panel, PRS_KEYS.open);
      await pressAndSettle(panel, PRS_KEYS.logs);

      expect({ opened, logsOf }).toEqual({ opened: ["pr 9", "https://ci/9"], logsOf: ["ci"] });
    });

    it("opens the chosen PR", async () => {
      const opened: string[] = [];
      const panel = await openPrs({
        list: listPrsOnMain(pr("9")),
        open: async (chosen) => void opened.push(chosen.id),
      });

      press(panel, PRS_KEYS.open);

      expect(opened).toEqual(["9"]);
    });

    it("shows a PR's runs when it is double-clicked, and a run's logs when that is", async () => {
      const logsOf: string[] = [];
      const panel = await openPrs({
        list: listPrsOnMain(pr("9")),
        listRuns: runsOf({ b9: [run("ci")] }),
        readLogs: async (chosen) => {
          logsOf.push(chosen.name);
          return "";
        },
      });

      panel.handleDoubleClick();
      await vi.advanceTimersByTimeAsync(0);
      panel.move(1);
      panel.handleDoubleClick();
      await vi.advanceTimersByTimeAsync(0);

      expect({ rows: panel.render(40, idle), logsOf }).toEqual({
        rows: ["  #9 t9", "    ✓ ci"],
        logsOf: ["ci"],
      });
    });
  });

  describe("its scopes", () => {
    it("switches to the next PR scope, wrapping around, and loads it at once", async () => {
      const asked: string[] = [];
      const list = async (scope: string) => {
        asked.push(scope);
        return { branch: "main", items: [] };
      };
      const panel = await openPrs({ list });

      await pressAndSettle(panel, PRS_KEYS.nextScope);
      const switched = panel.title();
      await pressAndSettle(panel, PRS_KEYS.nextScope);

      expect({ asked, switched, back: panel.title() }).toEqual({
        asked: ["mine", "all", "mine"],
        switched: "PRs · all",
        back: "PRs · mine",
      });
    });

    it("adds a scope from its name and its searches, one a line, and switches to it", async () => {
      const loaded: string[] = [];
      const kept: unknown[] = [];
      const panel = await openPrs({
        list: async (scope) => {
          loaded.push(scope);
          return { branch: "main", items: [] };
        },
        prompts: stubPrompts("team", "team:web\nlabel:urgent\n"),
        saveScopes: (scopes) => kept.push(scopes),
      });

      await pressAndSettle(panel, PRS_KEYS.newScope);

      expect({ title: panel.title(), loaded, kept }).toEqual({
        title: "PRs · team",
        loaded: ["mine", "team"],
        kept: [{ team: ["team:web", "label:urgent"] }],
      });
    });

    it("says under the list why a scope was not added, until the next move, and stays on the scope it showed", async () => {
      const panel = await openPrs({
        list: listPrsOnMain(pr("1"), pr("2")),
        prompts: stubPrompts("team", "is:open"),
        scopes: rejectingScopes("that name is taken"),
      });

      await pressAndSettle(panel, PRS_KEYS.newScope);
      const whenRefused = panel.render(60, idle);
      panel.move(1);

      expect({ whenRefused, afterAMove: panel.render(60, idle), title: panel.title() }).toEqual({
        whenRefused: ["  #1 t1", "  #2 t2", "that name is taken"],
        afterAMove: ["  #1 t1", "  #2 t2"],
        title: "PRs · mine",
      });
    });

    it("edits the shown scope's searches, filled in with what they are, and lists its PRs again", async () => {
      const filledIn: (string | undefined)[] = [];
      const kept: unknown[] = [];
      let loads = 0;
      const panel = await openPrs({
        list: async () => {
          loads++;
          return { branch: "main", items: [] };
        },
        prompts: {
          ...decliningPrompts,
          askText: async (_question, initialText) => {
            filledIn.push(initialText);
            return "author:@me\nis:open";
          },
          confirm: async () => true,
        },
        saveScopes: (scopes) => kept.push(scopes),
      });

      await pressAndSettle(panel, PRS_KEYS.editScope);

      expect({ filledIn, kept, loads }).toEqual({
        filledIn: ["mine"],
        kept: [{ mine: ["author:@me", "is:open"] }],
        loads: 2,
      });
    });

    it("says under the list why a scope's searches were not changed", async () => {
      const panel = await openPrs({
        prompts: stubPrompts(""),
        scopes: rejectingScopes("the project sets it"),
      });

      await pressAndSettle(panel, PRS_KEYS.editScope);

      expect(panel.render(60, idle).at(-1)).toBe("the project sets it");
    });

    it("removes a scope of yours once confirmed, going back to the first", async () => {
      const kept: unknown[] = [];
      const panel = await openPrs({
        scopeNames: ["mine"],
        userScopes: { team: ["team:web"] },
        prompts: stubPrompts(),
        saveScopes: (scopes) => kept.push(scopes),
      });
      await pressAndSettle(panel, PRS_KEYS.nextScope);
      const onYours = panel.title();

      await pressAndSettle(panel, PRS_KEYS.removeScope);

      expect({ onYours, title: panel.title(), kept }).toEqual({
        onYours: "PRs · team",
        title: "PRs · mine",
        kept: [{}],
      });
    });

    it("keeps a scope of yours when removing it is not confirmed", async () => {
      const kept: unknown[] = [];
      const panel = await openPrs({
        scopeNames: ["mine"],
        userScopes: { team: ["team:web"] },
        prompts: decliningPrompts,
        saveScopes: (scopes) => kept.push(scopes),
      });
      await pressAndSettle(panel, PRS_KEYS.nextScope);

      await pressAndSettle(panel, PRS_KEYS.removeScope);

      expect({ title: panel.title(), kept }).toEqual({ title: "PRs · team", kept: [] });
    });

    it("says under the list why a scope stays when it cannot be removed", async () => {
      const panel = await openPrs({
        prompts: stubPrompts(),
        scopes: rejectingScopes("it came with Shannon"),
      });

      await pressAndSettle(panel, PRS_KEYS.removeScope);

      expect(panel.render(60, idle).at(-1)).toBe("it came with Shannon");
    });

    it.each([
      ["the new scope's name", PRS_KEYS.newScope, [undefined]],
      ["the new scope's searches", PRS_KEYS.newScope, ["team", undefined]],
      ["the shown scope's searches", PRS_KEYS.editScope, [undefined]],
    ])(
      "changes nothing when the question for %s is left unanswered",
      async (_question, key, answers) => {
        const kept: unknown[] = [];
        const panel = await openPrs({
          prompts: stubPrompts(...answers),
          saveScopes: (scopes) => kept.push(scopes),
        });

        await pressAndSettle(panel, key);

        expect({ title: panel.title(), kept }).toEqual({ title: "PRs · mine", kept: [] });
      },
    );
  });

  describe("its summary", () => {
    it("sums itself up as how many PRs the shown scope lists", async () => {
      const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")) });

      expect(panel.summary()).toBe("PRs 2 mine");
    });

    it("sums itself up as still loading until its first list is in", async () => {
      const panel = await openPrs({ list: () => new Promise(() => {}) });

      expect(panel.summary()).toBe("PRs …");
    });

    it("sums itself up as failed when its list could not be loaded", async () => {
      const panel = await openPrs({
        list: async () => ({ branch: "main", error: "gh: not signed in" }),
      });

      expect(panel.summary()).toBe("PRs !");
    });
  });

  describe("loading", () => {
    it("loads the PRs again at once when told to reload", async () => {
      let loads = 0;
      const panel = await openPrs({ list: async () => ({ branch: `b${++loads}`, items: [] }) });

      panel.refresh();
      await vi.advanceTimersByTimeAsync(0);

      expect(loads).toBe(2);
    });

    it("loads nothing more when a question is answered after it was stopped", async () => {
      const loaded: string[] = [];
      let answerLate!: (searches: string) => void;
      const asked = ["team", new Promise<string>((resolve) => (answerLate = resolve))];
      const panel = await openPrs({
        list: async (scope) => {
          loaded.push(scope);
          return { branch: "main", items: [] };
        },
        prompts: {
          ...decliningPrompts,
          askText: async () => asked.shift(),
          confirm: async () => true,
        },
      });
      const beforeItStopped = loaded.length;

      await pressAndSettle(panel, PRS_KEYS.newScope);
      panel.close();
      answerLate("team:web");
      await vi.advanceTimersByTimeAsync(60_000);

      expect(loaded.length).toBe(beforeItStopped);
    });

    it("keeps its PRs, and the runs of one expanded, when a later load fails, saying what failed under them", async () => {
      let failing = false;
      const list = async () =>
        failing
          ? { branch: "main", error: "gh: timed out" }
          : { branch: "main", items: [pr("1"), pr("2")] };
      const panel = await openPrs({ list, listRuns: runsOf({ b2: [run("ci")] }), idleMs: 1000 });
      panel.move(1);
      await pressAndSettle(panel, PRS_KEYS.expand);

      failing = true;
      await vi.advanceTimersByTimeAsync(1000);

      expect(panel.render(40, idle)).toEqual(["  #1 t1", "  #2 t2", "    ✓ ci", "gh: timed out"]);
    });

    it("shows only what failed, not the PRs of the scope it showed before, when the scope it switches to cannot be loaded", async () => {
      const list = async (scope: string) =>
        scope === "mine"
          ? { branch: "main", items: [pr("1")] }
          : { branch: "main", error: "gh: timed out" };
      const panel = await openPrs({ list });

      await pressAndSettle(panel, PRS_KEYS.nextScope);

      expect({ title: panel.title(), rows: panel.render(40, idle) }).toEqual({
        title: "PRs · all",
        rows: ["gh: timed out"],
      });
    });

    it("stops loading once it is stopped", async () => {
      let loads = 0;
      const list = async () => ({ branch: `b${++loads}`, items: [] });
      const panel = await openPrs({ list, idleMs: 1000 });

      panel.close();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(loads).toBe(1);
    });
  });
});
