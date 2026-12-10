import { describe, expect, it } from "vitest";
import { AgentReports } from "../../cmd/agent/extensions/devloop/agent-reports.ts";
import type { Delivery } from "../../cmd/agent/extensions/devloop/report-dialog.ts";

function buildReports(isAutoTelling: boolean) {
  const sent: [string, Delivery][] = [];
  const remembered: boolean[] = [];
  const reports = new AgentReports(isAutoTelling, {
    send: (content, delivery) => sent.push([content, delivery]),
    saveAutoTell: (isOn) => remembered.push(isOn),
  });
  return { reports, sent, remembered };
}

describe("AgentReports", () => {
  it("sends a finish to the agent, for when it is free, only while automatic telling is on", () => {
    const { reports, sent } = buildReports(true);

    reports.reportFinish("first");
    reports.toggleAutoTell();
    reports.reportFinish("second");
    reports.toggleAutoTell();
    reports.reportFinish("third");

    expect(sent).toEqual([
      ["first", "whenFree"],
      ["third", "whenFree"],
    ]);
  });

  it("sends nothing when the user closes the box without telling", async () => {
    const { reports, sent } = buildReports(false);

    await reports.tell("Test runner jest failed", { askToTell: async () => undefined });

    expect(sent).toEqual([]);
  });

  it.each([
    ["", "Test runner jest failed"],
    ["  ", "Test runner jest failed"],
    ["it broke after the merge", "it broke after the merge\n\nTest runner jest failed"],
  ])("sends, with the context %j, as the user chose, automatic telling off", async (context, content) => {
    const { reports, sent } = buildReports(false);

    await reports.tell("Test runner jest failed", { askToTell: async () => ({ context, delivery: "interrupt" }) });

    expect(sent).toEqual([[content, "interrupt"]]);
  });

  it("starts with automatic telling on or off as it is given, and has each flip remembered", () => {
    const { reports, remembered } = buildReports(false);
    const atStart = reports.isAutoTelling();

    reports.toggleAutoTell();
    const flipped = reports.isAutoTelling();
    reports.toggleAutoTell();

    expect({ atStart, flipped, remembered }).toEqual({ atStart: false, flipped: true, remembered: [true, false] });
  });
});
