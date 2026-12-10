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
  it("sends a finish only for rows that tell by themselves", () => {
    const { reports, sent } = buildReports({ isOnByDefault: false });

    reports.toggleAutoTell("jest");
    reports.reportFinish("jest", "first");
    reports.reportFinish("lint", "quiet");
    reports.toggleAutoTell("jest");
    reports.reportFinish("jest", "second");

    expect(sent).toEqual([["first", "whenFree"]]);
  });

  it("sends nothing when the dialog is cancelled", async () => {
    const { reports, sent } = buildReports({ isOnByDefault: false });

    await reports.tell("Test runner jest failed", { askToTell: async () => undefined });

    expect(sent).toEqual([]);
  });

  it.each([
    ["", "Test runner jest failed"],
    ["  ", "Test runner jest failed"],
    ["it broke after the merge", "it broke after the merge\n\nTest runner jest failed"],
  ])("sends the report with the context %j", async (context, content) => {
    const { reports, sent } = buildReports({ isOnByDefault: false });

    await reports.tell("Test runner jest failed", { askToTell: async () => ({ context, delivery: "interrupt" }) });

    expect(sent).toEqual([[content, "interrupt"]]);
  });

  it("tells the agent through the prompts it is bound to", async () => {
    const { reports, sent } = buildReports({ isOnByDefault: false });
    const tellAgent = reports.bindPrompts({ askToTell: async () => ({ context: "", delivery: "interrupt" }) });

    tellAgent("Test runner jest failed");
    await Promise.resolve();

    expect(sent).toEqual([["Test runner jest failed", "interrupt"]]);
  });

  it("starts a row on its saved choice or the default, and saves each toggle", () => {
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
