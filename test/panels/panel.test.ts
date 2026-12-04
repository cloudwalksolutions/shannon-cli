import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { RunsPanel } from "../../cmd/agent/extensions/panels/panel.ts";
import type { Run, Status } from "../../cmd/agent/extensions/panels/runs.ts";

const plain = { fg: (_token: string, text: string) => text };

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
    const tagged = { fg: (token: string, text: string) => `<${token}>${text}` };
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

  it("says it is loading before the first answer", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "main" });

    expect(panel.render(40)).toContain("Loading runs for main…");
  });

  it("says there are no runs for the branch", () => {
    const panel = new RunsPanel(plain);
    panel.show({ branch: "feat/panels", runs: [] });

    expect(panel.render(40)).toContain("No runs for feat/panels");
  });
});
