import { describe, expect, it } from "vitest";
import { AgentReports } from "../../cmd/agent/extensions/devloop/agent-reports.ts";
import type { Delivery } from "../../cmd/agent/extensions/devloop/report-dialog.ts";

function buildReports(start: { isOnByDefault: boolean; choices?: Record<string, boolean> }) {
  const sent: [string, Delivery][] = [];
  const saved: [string, boolean][] = [];
  const reports = new AgentReports(start, {
    send: (content, delivery) => sent.push([content, delivery]),
    saveChoice: (name, isOn) => saved.push([name, isOn]),
  });
  return { reports, sent, saved };
}

describe("AgentReports", () => {
  it("sends a row's finish to the agent, for when it is free, only while that row tells by itself", () => {
    const { reports, sent } = buildReports({ isOnByDefault: false });

    reports.toggleAutoTell("jest");
    reports.reportFinish("jest", "first");
    reports.reportFinish("lint", "quiet");
    reports.toggleAutoTell("jest");
    reports.reportFinish("jest", "second");

    expect(sent).toEqual([["first", "whenFree"]]);
  });

  it("sends nothing when the user closes the box without telling", async () => {
    const { reports, sent } = buildReports({ isOnByDefault: false });

    await reports.tell("Test runner jest failed", { askToTell: async () => undefined });

    expect(sent).toEqual([]);
  });

  it.each([
    ["", "Test runner jest failed"],
    ["  ", "Test runner jest failed"],
    ["it broke after the merge", "it broke after the merge\n\nTest runner jest failed"],
  ])("sends, with the context %j, as the user chose, automatic telling off", async (context, content) => {
    const { reports, sent } = buildReports({ isOnByDefault: false });

    await reports.tell("Test runner jest failed", { askToTell: async () => ({ context, delivery: "interrupt" }) });

    expect(sent).toEqual([[content, "interrupt"]]);
  });

  it("starts each row on its own saved choice, else on the default, and has each flip saved by its name", () => {
    const { reports, saved } = buildReports({ isOnByDefault: true, choices: { lint: false } });
    const atStart = { jest: reports.isAutoTelling("jest"), lint: reports.isAutoTelling("lint") };

    reports.toggleAutoTell("jest");

    expect({ atStart, jest: reports.isAutoTelling("jest"), saved }).toEqual({
      atStart: { jest: true, lint: false },
      jest: false,
      saved: [["jest", false]],
    });
  });
});
