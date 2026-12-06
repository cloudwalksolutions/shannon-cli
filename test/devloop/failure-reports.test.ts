import { describe, expect, it } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";

function reportsStarting(on: boolean) {
  const sent: string[] = [];
  const remembered: boolean[] = [];
  const reports = new FailureReports(on, {
    send: (failure) => sent.push(failure),
    remember: (now) => remembered.push(now),
  });
  return { reports, sent, remembered };
}

describe("FailureReports", () => {
  it("sends a failure to the agent only while it is on", () => {
    const { reports, sent } = reportsStarting(true);

    reports.report("first");
    reports.flip();
    reports.report("second");
    reports.flip();
    reports.report("third");

    expect(sent).toEqual(["first", "third"]);
  });

  it("starts on or off as it is given, and has each flip remembered", () => {
    const { reports, remembered } = reportsStarting(false);
    const atStart = reports.isOn();

    reports.flip();
    const flipped = reports.isOn();
    reports.flip();

    expect({ atStart, flipped, remembered }).toEqual({ atStart: false, flipped: true, remembered: [true, false] });
  });
});
