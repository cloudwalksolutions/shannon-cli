import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { Pr } from "../../cmd/agent/extensions/devloop/prs.ts";
import { plain, selection } from "./themes.ts";

const pr = (id: string, title: string, branch: string): Pr => ({ id, title, branch, url: `https://gh/${id}` });

describe("PrsPanel", () => {
  it("shows why PRs could not be listed, within the width", () => {
    const panel = new PrsPanel(plain);
    panel.show({ branch: "main", error: "gh: not logged in to any hosts. Run gh auth login to authenticate." });

    const lines = panel.render(30);

    expect(lines.join("\n")).toContain("gh: not logged in");
    expect(lines.every((line) => visibleWidth(line) <= 30)).toBe(true);
  });

  it("says it is loading before the first answer", () => {
    const panel = new PrsPanel(plain);

    expect(panel.render(40)).toEqual(["Loading PRs…"]);
  });

  it("says when there are no PRs to show", () => {
    const panel = new PrsPanel(plain);
    panel.show({ branch: "main", prs: [] });

    expect(panel.render(40)).toEqual(["No open PRs"]);
  });

  it("pins the current branch's PR on top, marked, above the rest cut to the width", () => {
    const panel = new PrsPanel(plain);
    panel.show({
      branch: "feat/login",
      prs: [pr("12", "Speed up the build cache", "perf/cache"), pr("9", "Sign in with SSO", "feat/login")],
    });

    expect(panel.render(24).map(stripVTControlCharacters)).toEqual(["● #9 Sign in with SSO", "  #12 Speed up the bu..."]);
  });

  it("shows at most eight PRs, scrolling to keep the chosen one in view", () => {
    const panel = new PrsPanel(plain);
    panel.show({ branch: "main", prs: Array.from({ length: 12 }, (_, i) => pr(String(i + 1), "t", `b${i + 1}`)) });
    const first = panel.render(40);

    panel.move(9);
    const lines = panel.render(40);

    expect({ first: [first.length, first[0]], scrolled: [lines.length, lines[0], lines.at(-1)] }).toEqual({
      first: [8, "  #1 t"],
      scrolled: [8, "  #3 t", "  #10 t"],
    });
  });

  it("starts on the pinned PR and moves the selection, showing it while focused", () => {
    const panel = new PrsPanel(selection);
    panel.show({ branch: "feat/login", prs: [pr("12", "Cache", "perf/cache"), pr("9", "SSO", "feat/login")] });
    panel.focused = true;
    const first = panel.chosen()?.id;

    panel.move(1);

    expect({ first, then: panel.chosen()?.id, lines: panel.render(40) }).toEqual({
      first: "9",
      then: "12",
      lines: ["● #9 SSO", "[  #12 Cache]"],
    });
  });
});
