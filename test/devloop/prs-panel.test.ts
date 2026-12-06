import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import { pr, spyBg, stubPaint } from "./doubles.ts";

const idle = { focused: false, rows: 8 };

describe("PrsPanel", () => {
  it("shows why PRs could not be listed, within the width", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({ currentBranch: "main", error: "gh: not logged in to any hosts. Run gh auth login to authenticate." });

    const lines = panel.render(30, idle);

    expect(lines.join("\n")).toContain("gh: not logged in");
    expect(lines.every((line) => visibleWidth(line) <= 30)).toBe(true);
  });

  it("shows at most three lines of a long error, marking where it was cut", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({ currentBranch: "main", error: "one two three four five six seven eight nine ten" });

    expect([panel.render(10, idle), panel.render(20, idle)]).toEqual([
      ["one two", "three four", "five six…"],
      ["one two three four", "five six seven eight", "nine ten"],
    ]);
  });

  it("says it is loading before the first answer", () => {
    const panel = new PrsPanel(stubPaint);

    expect(panel.render(40, idle)).toEqual(["Loading PRs…"]);
  });

  it("says when there are no PRs to show", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({ currentBranch: "main", prs: [] });

    expect(panel.render(40, idle)).toEqual(["No open PRs"]);
  });

  it("pins the current branch's PR on top, marked, above the rest cut to the width", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({
      currentBranch: "feat/login",
      prs: [pr("12", "Speed up the build cache", "perf/cache"), pr("9", "Sign in with SSO", "feat/login")],
    });

    expect(panel.render(24, idle).map(stripVTControlCharacters)).toEqual([
      "● #9 Sign in with SSO",
      "  #12 Speed up the buil…",
    ]);
  });

  it("shows at most eight PRs, scrolling to keep the chosen one in view", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({ currentBranch: "main", prs: Array.from({ length: 12 }, (_, i) => pr(String(i + 1), "t")) });
    const first = panel.render(40, idle);

    panel.move(9);
    const lines = panel.render(40, idle);

    expect({ first: [first.length, first[0]], scrolled: [lines.length, lines[0], lines.at(-1)] }).toEqual({
      first: [8, "  #1 t"],
      scrolled: [8, "  #3 t", "  #10 t"],
    });
  });

  it("says which PRs are drafts", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({
      currentBranch: "main",
      prs: [
        { ...pr("1"), draft: true },
        { ...pr("2"), draft: false },
      ],
    });

    expect(panel.render(40, idle)).toEqual(["  #1 draft · t1", "  #2 t2"]);
  });

  it("keeps a quiet mark on the chosen PR while it is not focused, once a PR has been chosen", () => {
    const panel = new PrsPanel(stubPaint);
    panel.show({ currentBranch: "main", prs: [pr("1"), pr("2")] });
    const before = panel.render(40, idle);

    panel.move(1);

    expect([before, panel.render(40, { ...idle, marked: true }), panel.render(40, { ...idle, focused: true })]).toEqual(
      [
        ["  #1 t1", "  #2 t2"],
        ["  #1 t1", "› #2 t2"],
        ["  #1 t1", "  #2 t2"],
      ],
    );
  });

  it("starts on the pinned PR and moves the selection, showing it while focused", () => {
    const panel = new PrsPanel(spyBg);
    panel.show({ currentBranch: "feat/login", prs: [pr("12", "Cache", "perf/cache"), pr("9", "SSO", "feat/login")] });
    const first = panel.chosen()?.id;

    panel.move(1);

    expect({ first, next: panel.chosen()?.id, lines: panel.render(40, { ...idle, focused: true }) }).toEqual({
      first: "9",
      next: "12",
      lines: ["● #9 SSO", "[  #12 Cache]"],
    });
  });
});
