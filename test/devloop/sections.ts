import { vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import { type PrsHost, PrsSection } from "../../cmd/agent/extensions/devloop/prs-section.ts";
import { type RunsHost, RunsSection } from "../../cmd/agent/extensions/devloop/runs-section.ts";
import { type TestsHost, TestsSection } from "../../cmd/agent/extensions/devloop/tests-section.ts";
import { type Toggle, toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { stubPaint } from "./doubles.ts";

export type PrsGiven = PrsHost;

export type RunsGiven = Omit<RunsHost, "reports"> & ToldOrNot;

type ToldOrNot = { tell(message: string): void; tellAgent: Toggle };

export type TestsGiven = Omit<TestsHost, "reports"> & ToldOrNot;

export async function openPrs(given: Partial<PrsGiven> = {}) {
  const section = new PrsSection(stubPaint, {
    loadPrs: async () => ({ currentBranch: "main", prs: [] }),
    openPr: () => {},
    scopes: ["mine", "all"],
    idleMs: 60_000,
    onChosen: () => {},
    refresh: () => {},
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return section;
}

export async function openRuns({
  tell = () => {},
  tellAgent = toggle(true, () => {}),
  ...given
}: Partial<RunsGiven> = {}) {
  const section = new RunsSection(stubPaint, {
    loadRuns: async () => ({ branch: "main", runs: [] }),
    notify: () => {},
    idleMs: 60_000,
    watchMs: 1000,
    reports: new FailureReports(tellAgent, tell),
    showOutput: () => ({ setText: () => {} }),
    refresh: () => {},
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return section;
}

export function openTests({ tell = () => {}, tellAgent = toggle(true, () => {}), ...given }: Partial<TestsGiven> = {}) {
  return new TestsSection(stubPaint, {
    runTest: async () => ({ status: "pass", output: "", ms: 0 }),
    showOutput: () => {},
    runners: [{ name: "jest", command: ["npx", "jest"] }],
    reports: new FailureReports(tellAgent, tell),
    changed: () => {},
    ...given,
  });
}
