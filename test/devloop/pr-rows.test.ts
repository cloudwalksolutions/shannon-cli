import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { PrRows } from "../../cmd/agent/extensions/devloop/pr-rows.ts";
import { bracketedBg, pr, stubPaint } from "./doubles.ts";

const idle = { focused: false, rows: 8 };

describe("PrRows", () => {
  it("shows why PRs could not be listed, within the width", () => {
    const rows = new PrRows(stubPaint);
    rows.show({ currentBranch: "main", error: "gh: not logged in to any hosts. Run gh auth login to authenticate." });

    const lines = rows.render(30, idle);

    expect(lines.join("\n")).toContain("gh: not logged in");
    expect(lines.every((line) => visibleWidth(line) <= 30)).toBe(true);
  });

  it("shows at most three lines of a long error, marking where it was cut", () => {
    const rows = new PrRows(stubPaint);
    rows.show({ currentBranch: "main", error: "one two three four five six seven eight nine ten" });

    expect([rows.render(10, idle), rows.render(20, idle)]).toEqual([
      ["one two", "three four", "five six…"],
      ["one two three four", "five six seven eight", "nine ten"],
    ]);
  });

  it("says it is loading before the first answer", () => {
    const rows = new PrRows(stubPaint);

    expect(rows.render(40, idle)).toEqual(["Loading PRs…"]);
  });

  it("says when there are no PRs to show", () => {
    const rows = new PrRows(stubPaint);
    rows.show({ currentBranch: "main", items: [] });

    expect(rows.render(40, idle)).toEqual(["No open PRs"]);
  });

  it("pins the current branch's PR on top, marked, above the rest cut to the width", () => {
    const rows = new PrRows(stubPaint);
    rows.show({
      currentBranch: "feat/login",
      items: [pr("12", "Speed up the build cache", "perf/cache"), pr("9", "Sign in with SSO", "feat/login")],
    });

    expect(rows.render(24, idle).map(stripVTControlCharacters)).toEqual([
      "● #9 Sign in with SSO",
      "  #12 Speed up the buil…",
    ]);
  });

  it("shows at most eight PRs, scrolling to keep the chosen one in view", () => {
    const rows = new PrRows(stubPaint);
    rows.show({ currentBranch: "main", items: Array.from({ length: 12 }, (_, i) => pr(String(i + 1), "t")) });
    const first = rows.render(40, idle);

    rows.move(9);
    const lines = rows.render(40, idle);

    expect({ first: [first.length, first[0]], scrolled: [lines.length, lines[0], lines.at(-1)] }).toEqual({
      first: [8, "  #1 t"],
      scrolled: [8, "  #3 t", "  #10 t"],
    });
  });

  it("says which PRs are drafts", () => {
    const rows = new PrRows(stubPaint);
    rows.show({
      currentBranch: "main",
      items: [
        { ...pr("1"), draft: true },
        { ...pr("2"), draft: false },
      ],
    });

    expect(rows.render(40, idle)).toEqual(["  #1 draft · t1", "  #2 t2"]);
  });

  it("keeps a quiet mark on the chosen PR while it is not focused, once a PR has been chosen", () => {
    const rows = new PrRows(stubPaint);
    rows.show({ currentBranch: "main", items: [pr("1"), pr("2")] });
    const before = rows.render(40, idle);

    rows.move(1);

    expect([before, rows.render(40, { ...idle, marked: true }), rows.render(40, { ...idle, focused: true })]).toEqual([
      ["  #1 t1", "  #2 t2"],
      ["  #1 t1", "› #2 t2"],
      ["  #1 t1", "  #2 t2"],
    ]);
  });

  it("starts on the pinned PR and moves the selection, showing it while focused", () => {
    const rows = new PrRows(bracketedBg);
    rows.show({ currentBranch: "feat/login", items: [pr("12", "Cache", "perf/cache"), pr("9", "SSO", "feat/login")] });
    const first = rows.chosen()?.id;

    rows.move(1);

    expect({ first, next: rows.chosen()?.id, lines: rows.render(40, { ...idle, focused: true }) }).toEqual({
      first: "9",
      next: "12",
      lines: ["● #9 SSO", "[  #12 Cache]"],
    });
  });
});
