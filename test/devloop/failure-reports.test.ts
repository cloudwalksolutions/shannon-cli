import { describe, expect, it } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";

function buildReports(enabled: boolean) {
  const sent: string[] = [];
  const remembered: boolean[] = [];
  const reports = new FailureReports(enabled, {
    send: (failure) => sent.push(failure),
    saveEnabled: (isEnabled) => remembered.push(isEnabled),
  });
  return { reports, sent, remembered };
}

describe("FailureReports", () => {
  it("sends a failure to the agent only while it is on", () => {
    const { reports, sent } = buildReports(true);

    reports.report("first");
    reports.toggle();
    reports.report("second");
    reports.toggle();
    reports.report("third");

    expect(sent).toEqual(["first", "third"]);
  });

  it("starts on or off as it is given, and has each flip remembered", () => {
    const { reports, remembered } = buildReports(false);
    const atStart = reports.isEnabled();

    reports.toggle();
    const flipped = reports.isEnabled();
    reports.toggle();

    expect({ atStart, flipped, remembered }).toEqual({ atStart: false, flipped: true, remembered: [true, false] });
  });
});
