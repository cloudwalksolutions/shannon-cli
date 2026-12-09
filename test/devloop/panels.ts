import { vi } from "vitest";
import { FailureReports } from "../../cmd/agent/extensions/devloop/failure-reports.ts";
import type { ProgramDefinitions } from "../../cmd/agent/extensions/devloop/programs.ts";
import { type ProgramsHost, ProgramsPanel } from "../../cmd/agent/extensions/devloop/programs-panel.ts";
import { ProjectPrograms } from "../../cmd/agent/extensions/devloop/project-programs.ts";
import type { Pr, PrsView } from "../../cmd/agent/extensions/devloop/prs.ts";
import { type PrsHost, PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { Result, Runner } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { RunnersFile } from "../../cmd/agent/extensions/devloop/runners-file.ts";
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

export type RunsGiven = Omit<RunsHost, "pipeline"> & RunsHost["pipeline"];

export type TestsGiven = Pick<TestsHost, "showOutput" | "ask" | "reports"> & {
  file: Pick<RunnersFile, "load" | "save">;
  runTest(runner: Runner, signal: AbortSignal, onOutput: (soFar: string) => void): Promise<Result>;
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
    reports: spyReports().reports,
    showOutput: () => ({ setText: () => {} }),
    redraw: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return panel;
}

export function spyReports() {
  const told: string[] = [];
  const remembered: boolean[] = [];
  const reports = new FailureReports(true, {
    send: (failure) => {
      told.push(failure);
    },
    remember: (on) => {
      remembered.push(on);
    },
  });
  return { reports, told, remembered };
}

export function spyOutput() {
  const shown: string[][] = [];
  const closings: (() => void)[] = [];
  const showOutput = (title: string, text: string, onClose: () => void) => {
    const view = [title, text];
    shown.push(view);
    closings.push(onClose);
    return {
      setText: (newer: string) => {
        view[1] = newer;
      },
    };
  };
  return { shown, showOutput, close: () => closings.at(-1)?.() };
}

export const JEST = { name: "jest", command: ["npx", "jest"] };

export function fakeRunnersFile(held: Runner[] | undefined) {
  const saved: Runner[][] = [];
  return {
    saved,
    load: () => ({ definitions: saved.at(-1) ?? held, problems: [] }),
    save: (list: Runner[]) => {
      saved.push(list);
      return undefined;
    },
  };
}

export function fakeProgramsFile(held: ProgramDefinitions | undefined) {
  const saved: ProgramDefinitions[] = [];
  return {
    saved,
    load: () => ({ definitions: saved.at(-1) ?? held, problems: [] }),
    save: (programs: ProgramDefinitions) => {
      saved.push(programs);
      return undefined;
    },
  };
}

type StartedCommand = {
  command: string[];
  signal?: AbortSignal;
  print(soFar: string): void;
  end(code: number): void;
};

export type ProgramsGiven = Pick<ProgramsHost, "ask"> & { programs?: ProgramDefinitions; browserFails?: string };

export function openPrograms(given: Partial<ProgramsGiven> = {}) {
  const started: StartedCommand[] = [];
  const answering = new Set<number>();
  const { reports, told, remembered } = spyReports();
  const { shown, showOutput, close } = spyOutput();
  const file = fakeProgramsFile("programs" in given ? given.programs : { servers: [], jobs: [] });
  const programs = new ProjectPrograms(file.load().definitions, {
    exec: (command, args, { signal, onOutput = () => {} } = {}) =>
      new Promise((ended) =>
        started.push({
          command: [command, ...args],
          signal,
          print: onOutput,
          end: (code) => ended({ stdout: "", stderr: "", code }),
        }),
      ),
    answersOn: async (port) => answering.has(port),
    reports,
    redraw: () => {},
    file,
  });
  const opened: string[] = [];
  const openInBrowser = async (url: string) => {
    opened.push(url);
    return given.browserFails;
  };
  const ask = given.ask ?? declining;
  const panel = new ProgramsPanel(stubPaint, { programs, reports, showOutput, ask, openInBrowser });
  return { panel, programs, started, answering, told, remembered, shown, closeOutput: close, file, opened };
}

export function openTests(given: Partial<TestsGiven> = {}) {
  const {
    runTest = async () => ({ status: "pass", output: "", ms: 0 }),
    redraw = () => {},
    showOutput = spyOutput().showOutput,
    ask = declining,
    reports = spyReports().reports,
  } = given;
  const file = given.file ?? fakeRunnersFile("runners" in given ? given.runners : [JEST]);
  const runners = new TestRunners(file.load().definitions, { run: runTest, reports, redraw, file });
  return new TestsPanel(stubPaint, { runners, reports, showOutput, ask });
}
