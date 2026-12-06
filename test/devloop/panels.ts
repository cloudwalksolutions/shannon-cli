import { vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { Pr } from "../../cmd/agent/extensions/devloop/prs.ts";
import { type PrsHost, PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { Run } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsPanel } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { Scopes, type Searches } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { type TestsHost, TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { type Toggle, toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";
import { declining, stubPaint } from "./doubles.ts";

export type PrsView = { currentBranch: string; prs?: Pr[]; error?: string };

export type RunsView = { branch: string; runs?: Run[]; error?: string };

export type PrsGiven = Omit<PrsHost, "pullRequests"> & {
  keepScopes(yours: Searches): void;
  loadPrs(scope: string, signal: AbortSignal): Promise<PrsView>;
  openPr(pr: Pr): void;
  scopeNames: string[];
  yourScopes: Searches;
};

export const prsOnMain =
  (...prs: Pr[]) =>
  async (): Promise<PrsView> => ({ currentBranch: "main", prs });

export const runsOnMain =
  (...runs: Run[]) =>
  async (): Promise<RunsView> => ({ branch: "main", runs });

export type RunsGiven = Omit<RunsHost, "reports" | "pipeline"> &
  ToldOrNot & {
    loadRuns(branch: string | undefined, signal: AbortSignal): Promise<RunsView>;
    loadLogs?(run: Run, signal: AbortSignal): Promise<string>;
  };

type ToldOrNot = { tell(message: string): void; tellAgent: Toggle };

export type TestsGiven = Pick<TestsHost, "showOutput" | "ask"> &
  ToldOrNot & {
    keep(runners: Runner[]): void;
    runTest(runner: Runner, signal: AbortSignal): Promise<Result>;
    runners?: Runner[];
    changed(): void;
  };

export async function openPrs({
  loadPrs = prsOnMain(),
  openPr = () => {},
  scopeNames: names = ["mine", "all"],
  yourScopes = {},
  keepScopes = () => {},
  ask = declining,
  ...given
}: Partial<PrsGiven> = {}) {
  const shipped = Object.fromEntries(names.map((name) => [name, [name]]));
  const scopes = new Scopes(names[0], shipped, yourScopes, keepScopes);
  const panel = new PrsPanel(stubPaint, {
    pullRequests: {
      list: async (scope, signal) => {
        const { prs, ...view } = await loadPrs(scope, signal as AbortSignal);
        return { ...view, items: prs };
      },
      open: async (pr) => openPr(pr),
      get scopes() {
        return scopes.names();
      },
    },
    scopes,
    ask,
    idleMs: 60_000,
    onChosen: () => {},
    refresh: () => {},
    changed: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return panel;
}

export async function openRuns({
  tell = () => {},
  tellAgent = toggle(true, () => {}),
  loadRuns = async () => ({ branch: "main", runs: [] }),
  loadLogs,
  ...given
}: Partial<RunsGiven> = {}) {
  const noLogs = async () => "";
  const panel = new RunsPanel(stubPaint, {
    pipeline: {
      runsOn: async (branch, signal) => {
        const { runs, ...view } = await loadRuns(branch, signal as AbortSignal);
        return { ...view, items: runs };
      },
      logsOf: loadLogs ?? noLogs,
      hasLogs: loadLogs !== undefined,
    },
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
  return panel;
}

const JEST = { name: "jest", command: ["npx", "jest"] };

export function openTests(given: Partial<TestsGiven> = {}) {
  const {
    tell = () => {},
    tellAgent = toggle(true, () => {}),
    runTest = async () => ({ status: "pass", output: "", ms: 0 }),
    changed = () => {},
    showOutput = () => {},
    keep = () => {},
    ask = { for: async () => undefined, whether: async () => false },
  } = given;
  const all = "runners" in given ? given.runners : [JEST];
  const reports = new FailureReports(tellAgent, tell);
  const runners = new TestRunners(all, { run: runTest, reports, changed, now: () => Date.now(), keep });
  return new TestsPanel(stubPaint, { runners, reports, showOutput, ask });
}
