import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { RunsPanel } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { run, spyBg, spyFg, stubPaint } from "./doubles.ts";

const idle = { focused: false, spin: 0, rows: 8 };
const focused = { focused: true, spin: 0, rows: 8 };

describe("RunsPanel", () => {
  it("shows why runs could not be listed, within the width", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main", error: "gh: not logged in to any hosts. Run gh auth login to authenticate." });

    const lines = panel.render(30, idle);

    expect(lines.join("\n")).toContain("gh: not logged in");
    expect(lines.every((line) => visibleWidth(line) <= 30)).toBe(true);
  });

  it("lists each run with its status icon in the theme's color", () => {
    const panel = new RunsPanel(spyFg);
    panel.show({
      branch: "main",
      runs: [run("ci", "pass"), run("lint", "fail"), run("docs", "skipped"), run("deploy", "unknown")],
    });

    expect(panel.render(80, idle)).toEqual(["<success>✓ ci", "<error>✗ lint", "<muted>⊘ docs", "<warning>? deploy"]);
  });

  it("spins the icon of a running run, starting over after the last frame", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main", runs: [run("ci", "running")] });

    const icons = [0, 1, 10].map((spin) => panel.render(80, { ...idle, spin }));

    expect(icons).toEqual([["⠋ ci"], ["⠙ ci"], ["⠋ ci"]]);
  });

  it("shows what each run is for beside its name, and how long ago it started on the right", () => {
    const noon = Date.parse("2026-12-05T12:00:00Z");
    const panel = new RunsPanel(stubPaint, () => noon);
    const started = (minutesAgo: number) => noon - minutesAgo * 60_000;
    panel.show({
      branch: "main",
      runs: [
        { ...run("ci"), title: "Fix login", started: started(5) },
        { ...run("lint"), title: "", started: started(125) },
        { ...run("docs"), started: started(3 * 24 * 60) },
        { ...run("deploy"), started: noon },
      ],
    });
    const row = (left: string, right: string) => left.padEnd(30 - right.length) + right;

    expect(panel.render(30, idle)).toEqual([
      row("✓ ci Fix login", "5m"),
      row("✓ lint", "2h"),
      row("✓ docs", "3d"),
      row("✓ deploy", "now"),
    ]);
  });

  it("cuts a long run name to the width", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main", runs: [run("release-on-every-merge", "pass")] });

    expect(panel.render(12, idle).map(stripVTControlCharacters)).toEqual(["✓ release-o…"]);
  });

  it("says whether a move went anywhere", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main", runs: [run("ci"), run("lint")] });

    expect([panel.move(-1), panel.move(1), panel.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main", runs: [run("ci"), run("lint"), run("docs")] });
    panel.move(2);

    panel.toTop();

    expect(panel.chosen()?.name).toBe("ci");
  });

  it("chooses the row clicked among those on screen, also once it has scrolled, and none past the last", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main", runs: Array.from({ length: 6 }, (_, i) => run(`ci${i + 1}`)) });
    const chosenAfterClicking = (row: number) => {
      panel.render(40, { ...idle, rows: 3 });
      panel.chooseRow(row);
      return panel.chosen()?.name;
    };

    const second = chosenAfterClicking(1);
    panel.move(3);

    expect([second, chosenAfterClicking(0), chosenAfterClicking(5)]).toEqual(["ci2", "ci3", "ci3"]);
  });

  it("stops the selection at the first and last run", () => {
    const panel = new RunsPanel(spyBg);
    panel.show({ branch: "main", runs: [run("ci", "pass"), run("lint", "pass")] });

    panel.move(-1);
    const atTop = panel.render(80, focused);
    panel.move(5);

    expect([atTop, panel.render(80, focused)]).toEqual([
      ["[✓ ci]", "✓ lint"],
      ["✓ ci", "[✓ lint]"],
    ]);
  });

  it("keeps the chosen run selected when a refresh adds a newer one above it", () => {
    const panel = new RunsPanel(spyBg);
    panel.show({ branch: "main", runs: [run("ci", "pass"), run("lint", "pass")] });
    panel.move(1);

    panel.show({ branch: "main", runs: [run("deploy", "running"), run("ci", "pass"), run("lint", "pass")] });

    expect(panel.render(80, focused).at(-1)).toBe("[✓ lint]");
  });

  it("falls back to the last run when the chosen one is gone", () => {
    const panel = new RunsPanel(spyBg);
    panel.show({ branch: "main", runs: [run("ci", "pass"), run("lint", "pass"), run("docs", "pass")] });
    panel.move(2);

    panel.show({ branch: "main", runs: [run("deploy", "pass")] });

    expect(panel.render(80, focused)).toEqual(["[✓ deploy]"]);
  });

  it("shows no selection while it is not focused", () => {
    const panel = new RunsPanel(spyBg);
    panel.show({ branch: "main", runs: [run("ci", "pass")] });

    expect(panel.render(80, idle)).toEqual(["✓ ci"]);
  });

  it("says it is loading before the first answer", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "main" });

    expect(panel.render(40, idle)).toContain("Loading runs for main…");
  });

  it("says there are no runs for the branch", () => {
    const panel = new RunsPanel(stubPaint);
    panel.show({ branch: "feat/login", runs: [] });

    expect(panel.render(40, idle)).toContain("No runs for feat/login");
  });
});
