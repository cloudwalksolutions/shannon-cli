import { vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { Pr, PrsView } from "../../cmd/agent/extensions/devloop/prs.ts";
import { type PrsHost, PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { Run, RunsView } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsPanel } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { Scopes, type ScopesByName } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { type TestsHost, TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { declining, fakeScopesFile, stubPaint } from "./doubles.ts";

export type PrsGiven = Omit<PrsHost, "pullRequests"> &
  PrsHost["pullRequests"] & {
    keepScopes(yours: ScopesByName): void;
    scopeNames: string[];
    yourScopes: ScopesByName;
  };

export const prsOnMain =
  (...items: Pr[]) =>
  async (): Promise<PrsView> => ({ branch: "main", items });

export const runsOnMain =
  (...items: Run[]) =>
  async (): Promise<RunsView> => ({ branch: "main", items });

export type RunsGiven = Omit<RunsHost, "reports" | "pipeline"> & ToldOrNot & RunsHost["pipeline"];

type ToldOrNot = { tell(message: string): void; rememberTelling(on: boolean): void };

export type TestsGiven = Pick<TestsHost, "showOutput" | "ask"> &
  ToldOrNot & {
    keep(runners: Runner[]): void;
    runTest(runner: Runner, signal: AbortSignal): Promise<Result>;
    runners?: Runner[];
    redraw(): void;
  };

export async function openPrs({
  list = prsOnMain(),
  open = async () => {},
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
    pullRequests: { list, open },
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
  runsOn = runsOnMain(),
  logsOf = async () => "",
  lookUp = async () => undefined,
  ...given
}: Partial<RunsGiven> = {}) {
  const panel = new RunsPanel(stubPaint, {
    pipeline: { runsOn, logsOf, lookUp },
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
  return new TestsPanel(stubPaint, { runners, reports, showOutput, ask });
}
