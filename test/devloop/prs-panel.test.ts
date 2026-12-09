import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRS_KEYS } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import { decliningPrompts, idle, pr, press, pressAndSettle, stubPrompts } from "./doubles.ts";
import { listPrsOnMain, openPrs } from "./panels.ts";

const rejectingScopes = (reason: string) => ({
  findNext: () => "mine",
  resolveName: () => "mine",
  add: () => reason,
  change: () => reason,
  remove: () => reason,
  listSearches: () => [],
});

function spyShowRuns() {
  const chosen: (string | undefined)[] = [];
  return { chosen, showRuns: (branch?: string) => chosen.push(branch) };
}

describe("PrsPanel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("names no branch until a PR is chosen, then the chosen PR's branch as soon as the choice changes", async () => {
    const { chosen, showRuns } = spyShowRuns();
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")), showRuns });

    panel.move(1);

    expect(chosen).toEqual([undefined, "b2"]);
  });

  it("marks the PR whose runs are shown once one is chosen, while the keyboard is elsewhere", async () => {
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")) });
    const before = panel.render(40, idle);

    panel.move(1);

    expect([before, panel.render(40, idle)]).toEqual([
      ["  #1 t1", "  #2 t2"],
      ["  #1 t1", "› #2 t2"],
    ]);
  });

  it("names no branch for a move that goes nowhere", async () => {
    const { chosen, showRuns } = spyShowRuns();
    const panel = await openPrs({ list: listPrsOnMain(pr("1")), showRuns });

    panel.move(1);

    expect(chosen).toEqual([undefined]);
  });

  it("says whether a move went anywhere", async () => {
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")) });

    expect([panel.move(-1), panel.move(1), panel.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row, naming that PR's branch", async () => {
    const { chosen, showRuns } = spyShowRuns();
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")), showRuns });
    panel.move(1);

    panel.moveToTop();

    expect({ at: panel.badge(), named: chosen.at(-1) }).toEqual({ at: "1/2", named: "b1" });
  });

  it("chooses the row clicked, naming that PR's branch", async () => {
    const { chosen, showRuns } = spyShowRuns();
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")), showRuns });
    panel.render(40, idle);

    panel.chooseRow(1);

    expect({ at: panel.badge(), named: chosen.at(-1) }).toEqual({ at: "2/2", named: "b2" });
  });

  it("goes to its last row, naming that PR's branch", async () => {
    const { chosen, showRuns } = spyShowRuns();
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")), showRuns });

    panel.moveToBottom();

    expect({ at: panel.badge(), named: chosen.at(-1) }).toEqual({ at: "2/2", named: "b2" });
  });

  it("says which PR of how many is chosen, and nothing while there are none", async () => {
    const some = await openPrs({ list: listPrsOnMain(pr("1"), pr("2"), pr("3")) });
    const none = await openPrs();

    some.move(1);

    expect([some.badge(), none.badge()]).toEqual(["2/3", ""]);
  });

  it("opens the chosen PR", async () => {
    const opened: string[] = [];
    const panel = await openPrs({ list: listPrsOnMain(pr("9")), open: async (chosen) => void opened.push(chosen.id) });

    press(panel, PRS_KEYS.open);

    expect(opened).toEqual(["9"]);
  });

  it("opens the chosen PR when it is double-clicked", async () => {
    const opened: string[] = [];
    const panel = await openPrs({ list: listPrsOnMain(pr("9")), open: async (chosen) => void opened.push(chosen.id) });

    panel.handleDoubleClick();

    expect(opened).toEqual(["9"]);
  });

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
      prompts: { askText: async () => asked.shift(), confirm: async () => true },
    });
    const beforeItStopped = loaded.length;

    await pressAndSettle(panel, PRS_KEYS.newScope);
    panel.close();
    answerLate("team:web");
    await vi.advanceTimersByTimeAsync(60_000);

    expect(loaded.length).toBe(beforeItStopped);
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
      afterAMove: ["  #1 t1", "› #2 t2"],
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
    const panel = await openPrs({ prompts: stubPrompts(""), scopes: rejectingScopes("the project sets it") });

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

    expect({ onYours, title: panel.title(), kept }).toEqual({ onYours: "PRs · team", title: "PRs · mine", kept: [{}] });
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
    const panel = await openPrs({ prompts: stubPrompts(), scopes: rejectingScopes("it came with Shannon") });

    await pressAndSettle(panel, PRS_KEYS.removeScope);

    expect(panel.render(60, idle).at(-1)).toBe("it came with Shannon");
  });

  it.each([
    ["the new scope's name", PRS_KEYS.newScope, [undefined]],
    ["the new scope's searches", PRS_KEYS.newScope, ["team", undefined]],
    ["the shown scope's searches", PRS_KEYS.editScope, [undefined]],
  ])("changes nothing when the question for %s is left unanswered", async (_question, key, answers) => {
    const kept: unknown[] = [];
    const panel = await openPrs({ prompts: stubPrompts(...answers), saveScopes: (scopes) => kept.push(scopes) });

    await pressAndSettle(panel, key);

    expect({ title: panel.title(), kept }).toEqual({ title: "PRs · mine", kept: [] });
  });

  it("sums itself up as how many PRs the shown scope lists", async () => {
    const panel = await openPrs({ list: listPrsOnMain(pr("1"), pr("2")) });

    expect(panel.summary()).toBe("PRs 2 mine");
  });

  it("sums itself up as still loading until its first list is in", async () => {
    const panel = await openPrs({ list: () => new Promise(() => {}) });

    expect(panel.summary()).toBe("PRs …");
  });

  it("sums itself up as failed when its list could not be loaded", async () => {
    const panel = await openPrs({ list: async () => ({ branch: "main", error: "gh: not signed in" }) });

    expect(panel.summary()).toBe("PRs !");
  });

  it("keeps its PRs, and the runs of the one chosen, when a later load fails, saying what failed under them", async () => {
    const { chosen, showRuns } = spyShowRuns();
    let failing = false;
    const list = async () =>
      failing ? { branch: "main", error: "gh: timed out" } : { branch: "main", items: [pr("1"), pr("2")] };
    const panel = await openPrs({ list, showRuns, idleMs: 1000 });
    panel.move(1);

    failing = true;
    await vi.advanceTimersByTimeAsync(1000);

    expect({ runsOf: chosen.at(-1), rows: panel.render(40, idle) }).toEqual({
      runsOf: "b2",
      rows: ["  #1 t1", "› #2 t2", "gh: timed out"],
    });
  });

  it("shows only what failed, not the PRs of the scope it showed before, when the scope it switches to cannot be loaded", async () => {
    const list = async (scope: string) =>
      scope === "mine" ? { branch: "main", items: [pr("1")] } : { branch: "main", error: "gh: timed out" };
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
