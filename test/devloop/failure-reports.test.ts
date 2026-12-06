import { describe, expect, it } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";

describe("FailureReports", () => {
  it("sends a failure to the agent only while it is on", () => {
    const sent: string[] = [];
    const reports = new FailureReports(
      toggle(true, () => {}),
      (failure) => sent.push(failure),
    );

    reports.report("first");
    reports.flip();
    const whileOff = reports.isOn();
    reports.report("second");
    reports.flip();
    reports.report("third");

    expect({ whileOff, sent }).toEqual({ whileOff: false, sent: ["first", "third"] });
  });
});
