import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PrsHost, PrsSection } from "../../cmd/agent/extensions/devloop/prs-section.ts";
import { CONFIRM } from "../../cmd/agent/extensions/devloop/section.ts";
import { pr, press, stubPaint } from "./doubles.ts";

async function openPrs(given: Partial<PrsHost> = {}) {
  const section = new PrsSection(stubPaint, {
    loadPrs: async () => ({ currentBranch: "main", prs: [] }),
    openPr: () => {},
    scopes: ["mine", "all"],
    idleMs: 60_000,
    onChosen: () => {},
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return section;
}

describe("PrsSection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("names no branch until a PR is chosen, then the chosen PR's branch as soon as the choice changes", async () => {
    const chosen: (string | undefined)[] = [];
    const loadPrs = async () => ({ currentBranch: "my-feature", prs: [pr("1"), pr("2")] });
    const section = await openPrs({ loadPrs, onChosen: (branch) => chosen.push(branch) });

    section.move(1);

    expect(chosen).toEqual([undefined, "b2"]);
  });

  it("opens the chosen PR on enter", async () => {
    const opened: string[] = [];
    const loadPrs = async () => ({ currentBranch: "main", prs: [pr("9")] });
    const section = await openPrs({ loadPrs, openPr: (chosen) => opened.push(chosen.id) });

    press(section, CONFIRM);

    expect(opened).toEqual(["9"]);
  });

  it("switches to the next PR scope on s, wrapping around, and loads it at once", async () => {
    const asked: string[] = [];
    const loadPrs = async (scope: string) => {
      asked.push(scope);
      return { currentBranch: "main", prs: [] };
    };
    const section = await openPrs({ loadPrs });

    press(section, "s");
    await vi.advanceTimersByTimeAsync(0);
    const switched = section.title();
    press(section, "s");
    await vi.advanceTimersByTimeAsync(0);

    expect({ asked, switched, back: section.title() }).toEqual({
      asked: ["mine", "all", "mine"],
      switched: "PRs · all",
      back: "PRs · mine",
    });
  });

  it("stops loading once it is stopped", async () => {
    let loads = 0;
    const loadPrs = async () => ({ currentBranch: `b${++loads}`, prs: [] });
    const section = await openPrs({ loadPrs, idleMs: 1000 });

    section.stop();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(loads).toBe(1);
  });
});
