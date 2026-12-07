import { vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { Pr } from "../../cmd/agent/extensions/devloop/prs.ts";
import { type PrsHost, PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { Run } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsPanel } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { Scopes, type ScopesByName } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { type TestsHost, TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { declining, fakeScopesFile, stubPaint } from "./doubles.ts";

export type PrsView = { currentBranch: string; prs?: Pr[]; error?: string };

export type RunsView = { branch: string; runs?: Run[]; error?: string };

export type PrsGiven = Omit<PrsHost, "pullRequests"> & {
  keepScopes(yours: ScopesByName): void;
  loadPrs(scope: string, signal: AbortSignal): Promise<PrsView>;
  openPr(pr: Pr): void;
  scopeNames: string[];
  yourScopes: ScopesByName;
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
    lookUpRun?(run: Run, signal: AbortSignal): Promise<Run>;
  };

type ToldOrNot = { tell(message: string): void; rememberTelling(on: boolean): void };

export type TestsGiven = Pick<TestsHost, "showOutput" | "ask"> &
  ToldOrNot & {
    keep(runners: Runner[]): void;
    runTest(runner: Runner, signal: AbortSignal): Promise<Result>;
    runners?: Runner[];
    redraw(): void;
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
  const held = fakeScopesFile(yourScopes);
  const keeping = (refused: string | undefined) => {
    keepScopes(held.scopes());
    return refused;
  };
  const yours = {
    scopes: held.scopes,
    set: (name: string, searches: string[]) => keeping(held.set(name, searches)),
    remove: (name: string) => keeping(held.remove(name)),
  };
  const scopes = new Scopes(names[0], { shipped, yours, projects: {} });
  const panel = new PrsPanel(stubPaint, {
    pullRequests: {
      list: async (scope, signal) => {
        const { prs, ...view } = await loadPrs(scope, signal as AbortSignal);
        return { ...view, items: prs };
      },
      open: async (pr) => openPr(pr),
    },
    scopes,
    ask,
    idleMs: 60_000,
    showRunsOf: () => {},
    redraw: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return panel;
}

export async function openRuns({
  tell = () => {},
  rememberTelling = () => {},
  loadRuns = runsOnMain(),
  loadLogs,
  lookUpRun,
  ...given
}: Partial<RunsGiven> = {}) {
  const noLogs = async () => "";
  const noLookUp = async (): Promise<Run> => {
    throw new Error("this provider cannot look up a run");
  };
  const panel = new RunsPanel(stubPaint, {
    pipeline: {
      runsOn: async (branch, signal) => {
        const { runs, ...view } = await loadRuns(branch, signal as AbortSignal);
        return { ...view, items: runs };
      },
      logsOf: loadLogs ?? noLogs,
      hasLogs: loadLogs !== undefined,
      lookUp: (run, signal) => (lookUpRun ?? noLookUp)(run, signal as AbortSignal),
      canLookUpRuns: lookUpRun !== undefined,
    },
    notify: () => {},
    idleMs: 60_000,
    watchMs: 1000,
    reports: new FailureReports(true, { send: tell, remember: rememberTelling }),
    showOutput: () => ({ setText: () => {} }),
    redraw: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return panel;
}

const JEST = { name: "jest", command: ["npx", "jest"] };

export function openTests(given: Partial<TestsGiven> = {}) {
  const {
    tell = () => {},
    rememberTelling = () => {},
    runTest = async () => ({ status: "pass", output: "", ms: 0 }),
    redraw = () => {},
    showOutput = () => {},
    keep = () => {},
    ask = declining,
  } = given;
  const all = "runners" in given ? given.runners : [JEST];
  const reports = new FailureReports(true, { send: tell, remember: rememberTelling });
  let held = all;
  const file = {
    load: () => ({ runners: held, problems: [] }),
    save: (list: Runner[]) => {
      held = list;
      keep(list);
      return undefined;
    },
  };
  const runners = new TestRunners(all, { run: runTest, reports, redraw, file });
  return new TestsPanel(stubPaint, { runners, showOutput, ask });
}
