import { vi } from "vitest";
import { type PrsHost, PrsSection } from "../../cmd/agent/extensions/devloop/prs-section.ts";
import { type RunsHost, RunsSection } from "../../cmd/agent/extensions/devloop/runs-section.ts";
import { type TestsHost, TestsSection } from "../../cmd/agent/extensions/devloop/tests-section.ts";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { stubPaint } from "./doubles.ts";

export type PrsGiven = PrsHost;

export type RunsGiven = RunsHost;

export type TestsGiven = TestsHost;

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

export async function openRuns(given: Partial<RunsGiven> = {}) {
  const section = new RunsSection(stubPaint, {
    loadRuns: async () => ({ branch: "main", runs: [] }),
    notify: () => {},
    tell: () => {},
    idleMs: 60_000,
    watchMs: 1000,
    tellAgent: toggle(true, () => {}),
    showOutput: () => ({ setText: () => {} }),
    refresh: () => {},
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return section;
}

export function openTests(given: Partial<TestsGiven> = {}) {
  return new TestsSection(stubPaint, {
    runTest: async () => ({ status: "pass", output: "", ms: 0 }),
    tell: () => {},
    showOutput: () => {},
    runners: [{ name: "jest", command: ["npx", "jest"] }],
    tellAgent: toggle(true, () => {}),
    changed: () => {},
    ...given,
  });
}
