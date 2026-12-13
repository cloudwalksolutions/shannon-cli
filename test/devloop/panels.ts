import { vi } from "vitest";
import { AgentReports } from "../../cmd/agent/extensions/devloop/agent-reports.ts";
import type { Prompts } from "../../cmd/agent/extensions/devloop/ask.ts";
import type { ShowOutput } from "../../cmd/agent/extensions/devloop/output.ts";
import type { ProgramDefinitions } from "../../cmd/agent/extensions/devloop/programs.ts";
import {
  type ProgramsHost,
  ProgramsPanel,
} from "../../cmd/agent/extensions/devloop/programs-panel.ts";
import { ProjectPrograms } from "../../cmd/agent/extensions/devloop/project-programs.ts";
import type { Pr, PrsView } from "../../cmd/agent/extensions/devloop/prs.ts";
import { type PrsHost, PrsPanel } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import type { RunnerDefinition, RunResult } from "../../cmd/agent/extensions/devloop/runners.ts";
import type { RunnersFile } from "../../cmd/agent/extensions/devloop/runners-file.ts";
import type { Run, RunsView } from "../../cmd/agent/extensions/devloop/runs.ts";
import { type RunsHost, RunsPanel } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { Scopes, type ScopesByName } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { type TestsHost, TestsPanel } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { decliningPrompts, fakeScopesFile, stubPaint } from "./doubles.ts";

export type PrsGiven = Omit<PrsHost, "pullRequests" | "pipeline"> &
  PrsHost["pullRequests"] &
  Pick<PrsHost["pipeline"], "listRuns" | "readLogs"> & {
    saveScopes(user: ScopesByName): void;
    scopeNames: string[];
    userScopes: ScopesByName;
  };

const stubFailure = (name: string, report: string) => ({
  name,
  command: [],
  report,
  isExpected: false,
});

export const listPrsOnMain =
  (...items: Pr[]) =>
  async (): Promise<PrsView> => ({ branch: "main", items });

export const listRunsOnMain =
  (...items: Run[]) =>
  async (): Promise<RunsView> => ({ branch: "main", items });

export type RunsGiven = Omit<RunsHost, "pipeline"> & RunsHost["pipeline"];

export type TestsGiven = Pick<TestsHost, "showOutput" | "prompts" | "reports"> & {
  file: Pick<RunnersFile, "load" | "save">;
  runTest(
    definition: RunnerDefinition,
    signal: AbortSignal,
    onOutput: (output: string) => void,
  ): Promise<RunResult>;
  runners?: RunnerDefinition[];
  redraw(): void;
};

export async function openPrs({
  list = listPrsOnMain(),
  open = async () => undefined,
  rename = async () => undefined,
  scopeNames: names = ["mine", "all"],
  userScopes = {},
  saveScopes = () => {},
  prompts = decliningPrompts,
  ...given
}: Partial<PrsGiven> = {}) {
  const defaults = Object.fromEntries(names.map((name) => [name, [name]]));
  const file = fakeScopesFile(userScopes);
  const saveAll = (saveError: string | undefined) => {
    saveScopes(file.readScopes());
    return saveError;
  };
  const user = {
    readScopes: file.readScopes,
    set: (name: string, searches: string[]) => saveAll(file.set(name, searches)),
    remove: (name: string) => saveAll(file.remove(name)),
  };
  const scopes = new Scopes(names[0], { defaults, user, project: {} });
  const panel = new PrsPanel(stubPaint, {
    pullRequests: { list, open, rename },
    scopes,
    prompts,
    idleMs: 60_000,
    watchMs: 1000,
    pipeline: {
      listRuns: given.listRuns ?? (async (branch = "") => ({ branch, items: [] })),
      readLogs: given.readLogs ?? (async () => ""),
      lookUp: async () => undefined,
      buildFailure: stubFailure,
    },
    notify: () => {},
    reports: spyReports(false).reports,
    showOutput: () => ({ setText: () => {} }),
    openInBrowser: async () => undefined,
    redraw: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return panel;
}

export async function openRuns({
  listRuns = listRunsOnMain(),
  readLogs = async () => "",
  lookUp = async () => undefined,
  ...given
}: Partial<RunsGiven> = {}) {
  const panel = new RunsPanel(stubPaint, {
    pipeline: { listRuns, readLogs, lookUp, buildFailure: stubFailure },
    notify: () => {},
    idleMs: 60_000,
    watchMs: 1000,
    reports: spyReports(false).reports,
    showOutput: () => ({ setText: () => {} }),
    openInBrowser: async () => undefined,
    redraw: () => {},
    ...given,
  });
  await vi.advanceTimersByTimeAsync(0);
  return panel;
}

export function spyReports(
  isOnByDefault = true,
  prompts: Pick<Prompts, "askToTell"> = decliningPrompts,
) {
  const told: string[] = [];
  const remembered: [string, boolean][] = [];
  const reports = new AgentReports(
    { isOnByDefault },
    {
      send: (report) => {
        told.push(report);
      },
      saveChoice: (name, isOn) => {
        remembered.push([name, isOn]);
      },
      askToTell: (report) => prompts.askToTell(report),
    },
  );
  return { reports, told, remembered };
}

export function spyOutput() {
  const shown: string[][] = [];
  const writes: string[] = [];
  const closings: (() => void)[] = [];
  const tellings: (Pick<AgentReports, "tellAgent"> | undefined)[] = [];
  const showOutput: ShowOutput = (title, text, onClose, reports) => {
    const view = [title, text];
    shown.push(view);
    writes.push(text);
    closings.push(onClose);
    tellings.push(reports);
    return {
      setText: (newText: string) => {
        view[1] = newText;
        writes.push(newText);
      },
    };
  };
  return {
    shown,
    writes,
    showOutput,
    close: () => closings.at(-1)?.(),
    tellFromView: (report: string) => void tellings.at(-1)?.tellAgent(report),
  };
}

export const JEST = { name: "jest", command: ["npx", "jest"] };

export function fakeRunnersFile(loaded: RunnerDefinition[] | undefined) {
  const saved: RunnerDefinition[][] = [];
  return {
    saved,
    load: () => ({ definitions: saved.at(-1) ?? loaded, problems: [] }),
    save: (list: RunnerDefinition[]) => {
      saved.push(list);
      return undefined;
    },
  };
}

export function fakeProgramsFile(loaded: ProgramDefinitions | undefined) {
  const saved: ProgramDefinitions[] = [];
  return {
    saved,
    load: () => ({ definitions: saved.at(-1) ?? loaded, problems: [] }),
    save: (programs: ProgramDefinitions) => {
      saved.push(programs);
      return undefined;
    },
  };
}

type StartedCommand = {
  command: string[];
  signal?: AbortSignal;
  print(output: string): void;
  end(code: number): void;
};

export type ProgramsGiven = Pick<ProgramsHost, "prompts"> & {
  programs?: ProgramDefinitions;
  browserFails?: string;
  isTellingByDefault?: boolean;
};

export function openPrograms(given: Partial<ProgramsGiven> = {}) {
  const started: StartedCommand[] = [];
  const openPorts = new Set<number>();
  const { reports, told, remembered } = spyReports(
    given.isTellingByDefault ?? false,
    given.prompts,
  );
  const { shown, showOutput, close, tellFromView } = spyOutput();
  const file = fakeProgramsFile("programs" in given ? given.programs : { servers: [], jobs: [] });
  const programs = new ProjectPrograms(file.load().definitions, {
    exec: (command, args, { signal, onOutput = () => {} } = {}) =>
      new Promise((resolve) =>
        started.push({
          command: [command, ...args],
          signal,
          print: onOutput,
          end: (code) => resolve({ stdout: "", stderr: "", code }),
        }),
      ),
    isPortOpen: async (port) => openPorts.has(port),
    reports,
    redraw: () => {},
    file,
  });
  const opened: string[] = [];
  const openInBrowser = async (url: string) => {
    opened.push(url);
    return given.browserFails;
  };
  const prompts = given.prompts ?? decliningPrompts;
  const panel = new ProgramsPanel(stubPaint, {
    programs,
    reports,
    showOutput,
    prompts,
    openInBrowser,
  });
  return {
    panel,
    programs,
    started,
    openPorts,
    told,
    remembered,
    shown,
    closeOutput: close,
    tellFromView,
    file,
    opened,
  };
}

export function openTests(given: Partial<TestsGiven> = {}) {
  const {
    runTest = async () => ({ status: "pass", output: "", ms: 0 }),
    redraw = () => {},
    showOutput = spyOutput().showOutput,
    prompts = decliningPrompts,
    reports = spyReports(false).reports,
  } = given;
  const file = given.file ?? fakeRunnersFile("runners" in given ? given.runners : [JEST]);
  const runners = new TestRunners(file.load().definitions, { run: runTest, reports, redraw, file });
  return new TestsPanel(stubPaint, { runners, reports, showOutput, prompts });
}
