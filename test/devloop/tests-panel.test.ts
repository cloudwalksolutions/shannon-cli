import { describe, expect, it } from "vitest";
import { TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { plain, selection } from "./themes.ts";

describe("TestsPanel", () => {
  it("says how to add runners when the project has no runners file", () => {
    const panel = new TestsPanel(plain);

    expect(panel.render(60)).toEqual(["No test runners: add .pi/test-runners.json"]);
  });

  it("lists each runner with its status and how long its last run took, the time on the right", () => {
    const panel = new TestsPanel(plain);
    panel.show(["idle", "jest", "go", "lint"].map((name) => ({ name, command: [name] })));

    panel.mark("jest", { status: "running" });
    panel.mark("go", { status: "pass", ms: 1500 });
    panel.mark("lint", { status: "fail", ms: 200 });

    expect(panel.render(16)).toEqual(["· idle", "⠋ jest", "✓ go        1.5s", "✗ lint      0.2s"]);
  });

  it("chooses a runner with move, showing the choice while focused", () => {
    const panel = new TestsPanel(selection);
    panel.show(["jest", "go"].map((name) => ({ name, command: [name] })));
    panel.focused = true;

    panel.move(1);

    expect({ chosen: panel.chosen()?.name, lines: panel.render(20) }).toEqual({ chosen: "go", lines: ["· jest", "[· go]"] });
  });

  it("spins the icon of a running runner on each tick", () => {
    const panel = new TestsPanel(plain);
    panel.show([{ name: "jest", command: ["jest"] }]);
    panel.mark("jest", { status: "running" });

    panel.tick();

    expect(panel.render(20)).toEqual(["⠙ jest"]);
  });
});
