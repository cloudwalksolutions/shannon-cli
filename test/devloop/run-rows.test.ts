import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { RunRows } from "../../cmd/agent/extensions/devloop/run-rows.ts";
import { bracketedBg, run, stubPaint, taggedFg } from "./doubles.ts";

const idle = { focused: false, spin: 0, rows: 8 };
const focused = { focused: true, spin: 0, rows: 8 };

describe("RunRows", () => {
  it("shows why runs could not be listed, within the width", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main", error: "gh: not logged in to any hosts. Run gh auth login to authenticate." });

    const lines = rows.render(30, idle);

    expect(lines.join("\n")).toContain("gh: not logged in");
    expect(lines.every((line) => visibleWidth(line) <= 30)).toBe(true);
  });

  it("lists each run with its status icon in the theme's color", () => {
    const rows = new RunRows(taggedFg);
    rows.show({
      branch: "main",
      items: [run("ci", "pass"), run("lint", "fail"), run("docs", "skipped"), run("deploy", "unknown")],
    });

    expect(rows.render(80, idle)).toEqual(["<success>✓ ci", "<error>✗ lint", "<muted>⊘ docs", "<warning>? deploy"]);
  });

  it("spins the icon of a running run, starting over after the last frame", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main", items: [run("ci", "running")] });

    const icons = [0, 1, 10].map((spin) => rows.render(80, { ...idle, spin }));

    expect(icons).toEqual([["⠋ ci"], ["⠙ ci"], ["⠋ ci"]]);
  });

  it("shows what each run is for beside its name, and how long ago it started on the right", () => {
    const noon = Date.parse("2026-12-05T12:00:00Z");
    const rows = new RunRows(stubPaint, () => noon);
    const started = (minutesAgo: number) => noon - minutesAgo * 60_000;
    rows.show({
      branch: "main",
      items: [
        { ...run("ci"), title: "Fix login", started: started(5) },
        { ...run("lint"), title: "", started: started(125) },
        { ...run("docs"), started: started(3 * 24 * 60) },
        { ...run("deploy"), started: noon },
      ],
    });
    const row = (left: string, right: string) => left.padEnd(30 - right.length) + right;

    expect(rows.render(30, idle)).toEqual([
      row("✓ ci Fix login", "5m"),
      row("✓ lint", "2h"),
      row("✓ docs", "3d"),
      row("✓ deploy", "now"),
    ]);
  });

  it("cuts a long run name to the width", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main", items: [run("release-on-every-merge", "pass")] });

    expect(rows.render(12, idle).map(stripVTControlCharacters)).toEqual(["✓ release-o…"]);
  });

  it("says whether a move went anywhere", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main", items: [run("ci"), run("lint")] });

    expect([rows.move(-1), rows.move(1), rows.move(1)]).toEqual([false, true, false]);
  });

  it("goes to its first row", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main", items: [run("ci"), run("lint"), run("docs")] });
    rows.move(2);

    rows.toTop();

    expect(rows.chosen()?.name).toBe("ci");
  });

  it("chooses the row clicked among those on screen, also once it has scrolled, and none past the last", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main", items: Array.from({ length: 6 }, (_, i) => run(`ci${i + 1}`)) });
    const chosenAfterClicking = (row: number) => {
      rows.render(40, { ...idle, rows: 3 });
      rows.chooseRow(row);
      return rows.chosen()?.name;
    };

    const second = chosenAfterClicking(1);
    rows.move(3);

    expect([second, chosenAfterClicking(0), chosenAfterClicking(5)]).toEqual(["ci2", "ci3", "ci3"]);
  });

  it("stops the selection at the first and last run", () => {
    const rows = new RunRows(bracketedBg);
    rows.show({ branch: "main", items: [run("ci", "pass"), run("lint", "pass")] });

    rows.move(-1);
    const atTop = rows.render(80, focused);
    rows.move(5);

    expect([atTop, rows.render(80, focused)]).toEqual([
      ["[✓ ci]", "✓ lint"],
      ["✓ ci", "[✓ lint]"],
    ]);
  });

  it("keeps the chosen run selected when a refresh adds a newer one above it", () => {
    const rows = new RunRows(bracketedBg);
    rows.show({ branch: "main", items: [run("ci", "pass"), run("lint", "pass")] });
    rows.move(1);

    rows.show({ branch: "main", items: [run("deploy", "running"), run("ci", "pass"), run("lint", "pass")] });

    expect(rows.render(80, focused).at(-1)).toBe("[✓ lint]");
  });

  it("falls back to the last run when the chosen one is gone", () => {
    const rows = new RunRows(bracketedBg);
    rows.show({ branch: "main", items: [run("ci", "pass"), run("lint", "pass"), run("docs", "pass")] });
    rows.move(2);

    rows.show({ branch: "main", items: [run("deploy", "pass")] });

    expect(rows.render(80, focused)).toEqual(["[✓ deploy]"]);
  });

  it("shows no selection while it is not focused", () => {
    const rows = new RunRows(bracketedBg);
    rows.show({ branch: "main", items: [run("ci", "pass")] });

    expect(rows.render(80, idle)).toEqual(["✓ ci"]);
  });

  it("says it is loading before the first answer", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "main" });

    expect(rows.render(40, idle)).toContain("Loading runs for main…");
  });

  it("says there are no runs for the branch", () => {
    const rows = new RunRows(stubPaint);
    rows.show({ branch: "feat/login", items: [] });

    expect(rows.render(40, idle)).toContain("No runs for feat/login");
  });
});
