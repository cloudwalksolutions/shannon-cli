import { basename, join, resolve } from "node:path";
import {
  type ExtensionAPI,
  type ExtensionUIContext,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { AgentReports, FAILURE_CHANNEL } from "./agent-reports.ts";
import { buildPrompts, type Prompts } from "./ask.ts";
import { describeFailure, type Exec } from "./command.ts";
import { DEFAULT_SCOPES, resolveConfig } from "./config.ts";
import { DOCK_ACTIONS, Dock } from "./dock.ts";
import { watchFile } from "./file-follow.ts";
import type { Paint } from "./frame.ts";
import { findClash, isNonPrintingKey } from "./key.ts";
import { warnOfUnsentKeys } from "./key-support.ts";
import { type ShowOutput, showOutput } from "./output.ts";
import { runInProcessGroup } from "./own-process.ts";
import { CONFIRM, type Panel } from "./panel.ts";
import { Pipeline } from "./pipeline.ts";
import { isPortOpen } from "./port.ts";
import { Preferences, type SavingPanel } from "./preferences.ts";
import { buildProgramTools, toToolAnswer } from "./program-tools.ts";
import { ProgramsFile } from "./programs-file.ts";
import { PROGRAMS_KEYS, ProgramsPanel } from "./programs-panel.ts";
import { ProjectPrograms } from "./project-programs.ts";
import { PRS_KEYS, PrsPanel } from "./prs-panel.ts";
import { PullRequests } from "./pull-requests.ts";
import type { Delivery } from "./report-dialog.ts";
import { runDefinition } from "./runners.ts";
import { RunnersFile } from "./runners-file.ts";
import { RUNS_KEYS, RunsPanel } from "./runs-panel.ts";
import { Scopes } from "./scopes.ts";
import { ScopesFile } from "./scopes-file.ts";
import { SettingsFile } from "./settings-file.ts";
import {
  buildScreenPause,
  launchInBackground,
  openInTerminal,
  spawnInTerminal,
} from "./terminal.ts";
import type { Failure } from "./test-runner.ts";
import { buildTestRunnerTools } from "./test-runner-tools.ts";
import { TestRunners } from "./test-runners.ts";
import { TESTS_KEYS, TestsPanel } from "./tests-panel.ts";
import { WINDOW_KEYS } from "./window.ts";

const QUICK_COMMAND_TIMEOUT_MS = 30_000;

const BROWSER_COMMAND = process.platform === "darwin" ? "open" : "xdg-open";

const FILE_POLL_MS = 1000;

const PIPED_OUTPUT_ENV = { FORCE_COLOR: "1", CLICOLOR_FORCE: "1", PYTHONUNBUFFERED: "1" };

type ProcessGroupOptions = NonNullable<Parameters<typeof runInProcessGroup>[2]>;

type Folders = { agentDir: string; cwd: string };

const STATUS_KEY = "devloop";

const DELIVERY_OPTIONS = {
  whenFree: { deliverAs: "followUp", triggerTurn: true },
  interrupt: { deliverAs: "steer", triggerTurn: true },
  nextMessage: { deliverAs: "nextTurn" },
} as const satisfies Record<Delivery, Parameters<ExtensionAPI["sendMessage"]>[1]>;

type Ui = Pick<
  ExtensionUIContext,
  "custom" | "notify" | "setWidget" | "setStatus" | "theme" | "input" | "editor" | "confirm"
>;

export default function (
  pi: ExtensionAPI,
  folders: Folders = { agentDir: getAgentDir(), cwd: process.cwd() },
) {
  const projectSettingsDir = join(folders.cwd, ".shannon");
  const files = {
    user: SettingsFile.find(folders.agentDir, "devloop"),
    project: SettingsFile.find(projectSettingsDir, "devloop"),
    runners: SettingsFile.find(projectSettingsDir, "test-runners"),
    programs: SettingsFile.find(projectSettingsDir, "programs"),
  };
  const userSettings = files.user.read();
  const projectSettings = files.project.read();
  const {
    config,
    problems: configProblems,
    skippedPaths,
  } = resolveConfig([userSettings, { ...projectSettings, isProject: true }]);
  const scopes = new Scopes(config.prs.scope, {
    defaults: DEFAULT_SCOPES,
    user: new ScopesFile(userSettings.path),
    project: skippedPaths.includes(projectSettings.path)
      ? {}
      : new ScopesFile(projectSettings.path).readScopes(),
  });
  const runnersFile = new RunnersFile(files.runners);
  const { definitions: runners, problems: runnerProblems } = runnersFile.load();
  const programsFile = new ProgramsFile(files.programs);
  const { definitions: programDefinitions, problems: programProblems } = programsFile.load();
  const problems = [
    ...Object.values(files).flatMap((file) => file.describeIgnoredFile() ?? []),
    ...configProblems,
    ...runnerProblems,
    ...programProblems,
    ...findClashesWithPanelKeys(config.keys),
  ];
  const exec: Exec = (command, args, { cwd = ".", signal, timeout } = {}) =>
    pi.exec(command, args, { cwd: resolve(folders.cwd, cwd), signal, timeout });
  const runPiped = (command: string, args: string[], options: ProcessGroupOptions = {}) =>
    runInProcessGroup(command, args, {
      ...options,
      cwd: resolve(folders.cwd, options.cwd ?? "."),
      env: { ...PIPED_OUTPUT_ENV, ...options.env },
    });
  const buildQuickExec = (signal?: AbortSignal): Exec => {
    return (command, args) => exec(command, args, { signal, timeout: QUICK_COMMAND_TIMEOUT_MS });
  };
  const pipeline = new Pipeline(config.providers[config.runs.provider], buildQuickExec);
  const preferences = new Preferences(join(folders.agentDir, "devloop-state.json"), config);
  const idleMs = config.poll.idleSeconds * 1000;
  const sendToAgent = (content: string, delivery: Delivery) =>
    pi.sendMessage({ customType: "devloop", content, display: true }, DELIVERY_OPTIONS[delivery]);
  let sessionPrompts: Prompts | undefined;
  const askToTell = async (report: string) => sessionPrompts?.askToTell(report);
  const announceFailure = (failure: Failure) => pi.events.emit(FAILURE_CHANNEL, failure);
  const buildSavedReports = (panel: SavingPanel) =>
    new AgentReports(
      {
        isOnByDefault: config[panel].autoTell,
        choices: preferences.readAutoTellChoices(folders.cwd, panel),
      },
      {
        send: sendToAgent,
        saveChoice: (name, isOn) => preferences.saveAutoTellChoice(folders.cwd, panel, name, isOn),
        askToTell,
        announceFailure,
      },
    );
  const reports = {
    tests: buildSavedReports("tests"),
    runs: new AgentReports(
      { isOnByDefault: config.runs.autoTell },
      { send: sendToAgent, saveChoice: () => {}, askToTell, announceFailure },
    ),
    programs: buildSavedReports("programs"),
  };
  let dock: Dock | undefined;
  let redrawPanels = () => {};
  const programs = new ProjectPrograms(programDefinitions, {
    exec: runPiped,
    isPortOpen,
    reports: reports.programs,
    redraw: () => redrawPanels(),
    file: programsFile,
  });
  const openInBrowser = async (url: string) => {
    const result = await buildQuickExec()(BROWSER_COMMAND, [url]);
    return result.code === 0
      ? undefined
      : `Couldn't open the browser: ${describeFailure(BROWSER_COMMAND, result)}`;
  };
  const testRunners = new TestRunners(runners, {
    run: (runner, signal, onOutput) => runDefinition(runPiped, runner, signal, onOutput),
    reports: reports.tests,
    redraw: () => redrawPanels(),
    file: runnersFile,
  });
  let sessionPanels: Panel[] | undefined;
  const getPanels = (ui: Ui) => (sessionPanels ??= initPanels(ui));
  const initPanels = (ui: Ui): Panel[] => {
    const theme: Paint = {
      fg: (...text) => ui.theme.fg(...text),
      bg: (...text) => ui.theme.bg(...text),
    };
    const panels: Panel[] = [];
    const redraw = () => {
      ui.setStatus(STATUS_KEY, panels.flatMap((panel) => panel.summary() ?? []).join(" · "));
      dock?.redraw();
    };
    redrawPanels = redraw;
    panels.push(...buildPanels(ui, theme, redraw));
    redraw();
    return panels;
  };
  const buildPanels = (ui: Ui, theme: Paint, redraw: () => void): Panel[] => {
    const prompts = buildPrompts(ui);
    sessionPrompts = prompts;
    const showOutputOverSession: ShowOutput = (...args) => showOutput(ui, ...args);
    const runsOfABranch = {
      pipeline,
      notify: (message: string, level: "info" | "error") => {
        process.stdout.write("\x07");
        ui.notify(message, level);
      },
      idleMs,
      watchMs: config.poll.watchSeconds * 1000,
      reports: reports.runs,
      showOutput: showOutputOverSession,
      openInBrowser,
      redraw,
      prompts,
    };
    const runsPanel = new RunsPanel(theme, runsOfABranch);
    const prsPanel = new PrsPanel(theme, {
      ...runsOfABranch,
      pullRequests: new PullRequests(config.prs, scopes, buildQuickExec),
      scopes,
    });
    const testsPanel = new TestsPanel(theme, {
      runners: testRunners,
      reports: reports.tests,
      showOutput: showOutputOverSession,
      prompts,
    });
    const programsPanel = new ProgramsPanel(theme, {
      programs,
      reports: reports.programs,
      showOutput: showOutputOverSession,
      prompts,
      openInBrowser,
    });
    programsPanel.refresh();
    return [testsPanel, programsPanel, prsPanel, runsPanel];
  };
  const gitAppName = basename(config.gitApp.command[0]);
  const openGitApp = (ui: Ui) =>
    openInTerminal(
      { name: gitAppName, ...config.gitApp },
      {
        isInTmux: Boolean(process.env.TMUX),
        cwd: folders.cwd,
        exec,
        hasProgram: async (program) =>
          (await exec("sh", ["-c", 'command -v "$1"', "sh", program])).code === 0,
        pauseScreen: buildScreenPause(ui),
        spawn: (command, args) => spawnInTerminal(command, args, folders.cwd),
        launch: (command, args) => launchInBackground(command, args, folders.cwd),
        notify: (message) => ui.notify(message, "error"),
      },
    );
  const toolCommands = [
    {
      key: config.keys.gitApp,
      label: gitAppName,
      description: `Open ${gitAppName} in this project`,
      act: openGitApp,
    },
  ];
  const getDock = (ui: Ui) =>
    (dock ??= new Dock(ui, {
      mode: preferences.mode,
      onMode: (mode) => preferences.saveMode(mode),
      showKeys: (title, text) => void showOutput(ui, title, text),
      width: preferences.width,
      onWidth: (width) => preferences.saveWidth(width),
      hidden: preferences.hiddenPanels,
      onHidden: (names) => preferences.saveHiddenPanels(names),
      keys: config.keys,
      commands: toolCommands.map(({ key, label, act }) => ({
        keys: key,
        label,
        act: () => void act(ui),
      })),
      panels: getPanels(ui),
    }));

  for (const { name, description, parameters, execute } of [
    ...buildProgramTools(programs),
    ...buildTestRunnerTools(testRunners),
  ]) {
    pi.registerTool({
      name,
      label: name,
      description,
      promptSnippet: description,
      parameters,
      execute: async (_callId, params) => {
        const { text, details } = toToolAnswer(await execute(params));
        return { content: [{ type: "text", text }], details };
      },
    });
  }

  let stopFileWatchers = () => {};

  pi.on("session_start", async (_event, ctx) => {
    const warnOfProblems = (found: string[]) => {
      if (found.length) ctx.ui.notify(["devloop config:", ...found].join("\n"), "warning");
    };
    warnOfProblems(problems);
    const reloadOnChange = (file: SettingsFile, collection: { reload(): string[] }) => {
      const reload = () => warnOfProblems(collection.reload());
      return watchFile(
        () => file.readModifiedAt(),
        reload,
        FILE_POLL_MS,
        (error) => warnOfProblems([error.message]),
      );
    };
    const stopWatchers = [
      reloadOnChange(files.programs, programs),
      reloadOnChange(files.runners, testRunners),
    ];
    stopFileWatchers = () => {
      for (const stop of stopWatchers) stop();
    };
    if (ctx.mode !== "tui") return;
    getPanels(ctx.ui);
    if (config.openOnStart) getDock(ctx.ui).toggle();
    await warnOfUnsentKeys(ctx.ui, config.keys, process.env.TMUX ? buildQuickExec() : undefined);
  });

  pi.on("session_shutdown", async () => {
    stopFileWatchers();
    dock?.close();
    for (const panel of sessionPanels ?? []) panel.close();
    await programs.stopAll();
  });

  const registerGlobalShortcut = (key: KeyId, description: string, act: (ui: Ui) => unknown) => {
    if (!isNonPrintingKey(key)) return;
    pi.registerShortcut(key, {
      description,
      handler: async (ctx) => {
        if (ctx.mode === "tui") await act(ctx.ui);
      },
    });
  };
  const { keys } = config;

  for (const action of DOCK_ACTIONS) {
    registerGlobalShortcut(keys[action.key], action.description, (ui) => action.act(getDock(ui)));
  }
  for (const tool of toolCommands) registerGlobalShortcut(tool.key, tool.description, tool.act);
}

const PANEL_KEYS = [WINDOW_KEYS, PRS_KEYS, RUNS_KEYS, TESTS_KEYS, PROGRAMS_KEYS]
  .flatMap((keys) => Object.values(keys))
  .filter((key) => key !== CONFIRM);

function findClashesWithPanelKeys(settings: Record<string, string>): string[] {
  return Object.entries(settings).flatMap(([action, key]) => {
    const clash = findClash(key, PANEL_KEYS);
    return clash ? [`keys.${action} (${key}) clashes with ${clash}, which the panels use`] : [];
  });
}
