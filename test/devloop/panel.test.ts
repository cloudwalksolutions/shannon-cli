import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { RunsPanel } from "../../cmd/agent/extensions/devloop/panel.ts";
import type { Run, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import { plain, selection, tagged } from "./themes.ts";


const run = (name: string, status: Status): Run => ({ id: name, name, url: "", status });

describe("RunsPanel", () => {
  it("shows why runs could not be listed, within the width", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "main", error: "gh: not logged in to any hosts. Run gh auth login to authenticate." });

    const lines = panel.render(30);

    expect(lines.join("\n")).toContain("gh: not logged in");
    expect(lines.every((line) => visibleWidth(line) <= 30)).toBe(true);
  });

  it("lists each run with its status icon in the theme's color", () => {
    const panel = new RunsPanel(tagged);
    panel.show({
      branch: "main",
      runs: [run("ci", "pass"), run("lint", "fail"), run("docs", "skipped"), run("deploy", "unknown")],
    });

    expect(panel.render(80)).toEqual(["<success>✓ ci", "<error>✗ lint", "<muted>⊘ docs", "<warning>? deploy"]);
  });

  it("spins the icon of a running run on each tick", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "main", runs: [run("ci", "running")] });
    const first = panel.render(80);

    panel.tick();

    expect([first, panel.render(80)]).toEqual([["⠋ ci"], ["⠙ ci"]]);
  });

  it("cuts a long run name to the width", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "main", runs: [run("release-on-every-merge", "pass")] });

    expect(panel.render(12).map(stripVTControlCharacters)).toEqual(["✓ release..."]);
  });

  it("stops the selection at the first and last run", () => {
    const panel = new RunsPanel(selection);
    panel.show({ branch: "main", runs: [run("ci", "pass"), run("lint", "pass")] });
    panel.focused = true;

    panel.move(-1);
    const atTop = panel.render(80);
    panel.move(5);

    expect([atTop, panel.render(80)]).toEqual([
      ["[✓ ci]", "✓ lint"],
      ["✓ ci", "[✓ lint]"],
    ]);
  });

  it("keeps the chosen run selected when a refresh adds a newer one above it", () => {
    const panel = new RunsPanel(selection);
    panel.show({ branch: "main", runs: [run("ci", "pass"), run("lint", "pass")] });
    panel.focused = true;
    panel.move(1);

    panel.show({ branch: "main", runs: [run("deploy", "running"), run("ci", "pass"), run("lint", "pass")] });

    expect(panel.render(80).at(-1)).toBe("[✓ lint]");
  });

  it("falls back to the last run when the chosen one is gone", () => {
    const panel = new RunsPanel(selection);
    panel.show({ branch: "main", runs: [run("ci", "pass"), run("lint", "pass"), run("docs", "pass")] });
    panel.focused = true;
    panel.move(2);

    panel.show({ branch: "main", runs: [run("deploy", "pass")] });

    expect(panel.render(80)).toEqual(["[✓ deploy]"]);
  });

  it("shows no selection while it is not focused", () => {
    const panel = new RunsPanel(selection);
    panel.show({ branch: "main", runs: [run("ci", "pass")] });

    expect(panel.render(80)).toEqual(["✓ ci"]);
  });

  it("says it is loading before the first answer", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "main" });

    expect(panel.render(40)).toContain("Loading runs for main…");
  });

  it("says there are no runs for the branch", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "feat/login", runs: [] });

    expect(panel.render(40)).toContain("No runs for feat/login");
  });
});
