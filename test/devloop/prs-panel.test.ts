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
      "  #12 Speed up the bu...",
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
