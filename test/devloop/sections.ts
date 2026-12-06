import { vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { Pr, PrsView } from "../../cmd/agent/extensions/devloop/prs.ts";
import { type PrsHost, PrsSection } from "../../cmd/agent/extensions/devloop/prs-section.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { Run, RunsView } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsSection } from "../../cmd/agent/extensions/devloop/runs-section.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { type TestsHost, TestsSection } from "../../cmd/agent/extensions/devloop/tests-section.ts";
import { type Toggle, toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { stubPaint } from "./doubles.ts";

export type PrsGiven = Omit<PrsHost, "pullRequests"> & {
  loadPrs(scope: string, signal: AbortSignal): Promise<PrsView>;
  openPr(pr: Pr): void;
  scopes: string[];
};

export type RunsGiven = Omit<RunsHost, "reports" | "pipeline"> &
  ToldOrNot & {
    loadRuns(branch: string | undefined, signal: AbortSignal): Promise<RunsView>;
    loadLogs?(run: Run, signal: AbortSignal): Promise<string>;
  };

type ToldOrNot = { tell(message: string): void; tellAgent: Toggle };

export type TestsGiven = Pick<TestsHost, "showOutput"> &
  ToldOrNot & {
    runTest(runner: Runner, signal: AbortSignal): Promise<Result>;
    runners?: Runner[];
    changed(): void;
  };

export async function openPrs({
  loadPrs = async () => ({ currentBranch: "main", prs: [] }),
  openPr = () => {},
  scopes = ["mine", "all"],
  ...given
}: Partial<PrsGiven> = {}) {
  const section = new PrsSection(stubPaint, {
    pullRequests: { list: loadPrs, open: async (pr) => openPr(pr), scopes },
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
  loadRuns = async () => ({ branch: "main", runs: [] }),
  loadLogs,
  ...given
}: Partial<RunsGiven> = {}) {
  const noLogs = async () => "";
  const section = new RunsSection(stubPaint, {
    pipeline: { runsOn: loadRuns, logsOf: loadLogs ?? noLogs, hasLogs: loadLogs !== undefined },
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

const JEST = { name: "jest", command: ["npx", "jest"] };

export function openTests(given: Partial<TestsGiven> = {}) {
  const {
    tell = () => {},
    tellAgent = toggle(true, () => {}),
    runTest = async () => ({ status: "pass", output: "", ms: 0 }),
    changed = () => {},
    showOutput = () => {},
  } = given;
  const all = "runners" in given ? given.runners : [JEST];
  const reports = new FailureReports(tellAgent, tell);
  const runners = new TestRunners(all, { run: runTest, reports, changed, now: () => Date.now() });
  return new TestsSection(stubPaint, { runners, reports, showOutput });
}
