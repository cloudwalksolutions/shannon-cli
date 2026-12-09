import { join, resolve } from "node:path";
import { type ExtensionAPI, type ExtensionUIContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { askThrough } from "./ask.ts";
import { describeFailure, type Exec } from "./command.ts";
import { resolveConfig, SHIPPED_SCOPES } from "./config.ts";
import { DOCK_ACTIONS, Dock } from "./dock.ts";
import { FailureReports } from "./failure-reports.ts";
import { followFile } from "./file-follow.ts";
import type { Paint } from "./frame.ts";
import { findClash, typesNothingInTheChat } from "./key.ts";
import { warnOfKeysThatCannotArrive } from "./key-support.ts";
import { showOutput } from "./output.ts";
import { runInItsOwnGroup } from "./own-process.ts";
import { CONFIRM, type Panel } from "./panel.ts";
import { Pipeline } from "./pipeline.ts";
import { answersOn } from "./port.ts";
import { Preferences, type ToldPanel } from "./preferences.ts";
import { buildProgramTools } from "./program-tools.ts";
import { ProgramsFile } from "./programs-file.ts";
import { PROGRAMS_KEYS, ProgramsPanel } from "./programs-panel.ts";
import { ProjectPrograms } from "./project-programs.ts";
import { PRS_KEYS, PrsPanel } from "./prs-panel.ts";
import { PullRequests } from "./pull-requests.ts";
import { runCommandOf } from "./runners.ts";
import { RunnersFile } from "./runners-file.ts";
import { RUNS_KEYS, RunsPanel } from "./runs-panel.ts";
import { Scopes } from "./scopes.ts";
import { ScopesFile } from "./scopes-file.ts";
import { SettingsFile } from "./settings-file.ts";
import { holdTheTerminalWith, openInTerminal, pauseScreen } from "./terminal.ts";
import { TestRunners } from "./test-runners.ts";
import { TESTS_KEYS, TestsPanel } from "./tests-panel.ts";
import { WINDOW_KEYS } from "./window.ts";

const QUICK_COMMAND_MS = 30_000;

const OPENS_AN_ADDRESS = process.platform === "darwin" ? "open" : "xdg-open";

const FOLLOW_FILES_EVERY_MS = 1000;

const SEEN_THROUGH_A_PIPE = { FORCE_COLOR: "1", CLICOLOR_FORCE: "1", PYTHONUNBUFFERED: "1" };

type OwnGroupOptions = NonNullable<Parameters<typeof runInItsOwnGroup>[2]>;

type Folders = { agentDir: string; cwd: string };

const OVERVIEW = "devloop";

type Ui = Pick<
  ExtensionUIContext,
  "custom" | "notify" | "setWidget" | "setStatus" | "theme" | "input" | "editor" | "confirm"
>;

export default function (pi: ExtensionAPI, folders: Folders = { agentDir: getAgentDir(), cwd: process.cwd() }) {
  const projectsOwn = join(folders.cwd, ".shannon");
  const files = {
    yours: SettingsFile.find(folders.agentDir, "devloop"),
    projects: SettingsFile.find(projectsOwn, "devloop"),
    runners: SettingsFile.find(projectsOwn, "test-runners"),
    programs: SettingsFile.find(projectsOwn, "programs"),
  };
  const yourSettings = files.yours.read();
  const projectsSettings = files.projects.read();
  const {
    config,
    problems: configProblems,
    leftOut,
  } = resolveConfig([yourSettings, { ...projectsSettings, fromProject: true }]);
  const scopes = new Scopes(config.prs.scope, {
    shipped: SHIPPED_SCOPES,
    yours: new ScopesFile(yourSettings.path),
    projects: leftOut.includes(projectsSettings.path) ? {} : new ScopesFile(projectsSettings.path).scopes(),
  });
  const runnersFile = new RunnersFile(files.runners.path);
  const { runners, problems: runnerProblems } = runnersFile.load();
  const programsFile = new ProgramsFile(files.programs.path);
  const { programs: programsWritten, problems: programProblems } = programsFile.load();
  const problems = [
    ...Object.values(files).flatMap((file) => file.describeIgnoredTwin() ?? []),
    ...configProblems,
    ...runnerProblems,
    ...programProblems,
    ...findClashesWithPanelKeys(config.keys),
  ];
  const exec: Exec = (command, args, { cwd = ".", signal, timeout } = {}) =>
    pi.exec(command, args, { cwd: resolve(folders.cwd, cwd), signal, timeout });
  const runInTheProject = (command: string, args: string[], given: OwnGroupOptions = {}) =>
    runInItsOwnGroup(command, args, { ...given, cwd: resolve(folders.cwd, given.cwd ?? ".") });
  const quickly = (signal?: AbortSignal): Exec => {
    return (command, args) => exec(command, args, { signal, timeout: QUICK_COMMAND_MS });
  };
  const pipeline = new Pipeline(config.providers[config.runs.provider], quickly);
  const preferences = new Preferences(join(folders.agentDir, "devloop-state.json"), config);
  const idleMs = config.poll.idleSeconds * 1000;
  const tell = (content: string) =>
    pi.sendMessage({ customType: "devloop", content, display: true }, { deliverAs: "nextTurn" });
  const reportsOf = (panel: ToldPanel) => {
    const remember = (on: boolean) => preferences.rememberTelling(panel, on);
    return new FailureReports(preferences.tellsAgentAbout(panel), { send: tell, remember });
  };
  const reports = { tests: reportsOf("tests"), runs: reportsOf("runs"), programs: reportsOf("programs") };
  let dock: Dock | undefined;
  let redrawPanels = () => {};
  const programs = new ProjectPrograms(programsWritten, {
    exec: (command, args, options) =>
      runInTheProject(command, args, { ...options, env: { ...SEEN_THROUGH_A_PIPE, ...options?.env } }),
    answersOn,
    reports: reports.programs,
    redraw: () => redrawPanels(),
    file: programsFile,
  });
  const openInBrowser = async (url: string) => {
    const opened = await quickly()(OPENS_AN_ADDRESS, [url]);
    return opened.code === 0 ? undefined : `Couldn't open the browser: ${describeFailure(OPENS_AN_ADDRESS, opened)}`;
  };
  const testRunners = new TestRunners(runners, {
    run: (runner, signal, onOutput) => runCommandOf(runInTheProject, runner, signal, onOutput),
    reports: reports.tests,
    redraw: () => redrawPanels(),
    file: runnersFile,
  });
  let sessionsPanels: Panel[] | undefined;
  const panelsIn = (ui: Ui) => (sessionsPanels ??= panelsShownThrough(ui));
  const panelsShownThrough = (ui: Ui): Panel[] => {
    const theme: Paint = { fg: (...text) => ui.theme.fg(...text), bg: (...text) => ui.theme.bg(...text) };
    const panels: Panel[] = [];
    const redraw = () => {
      ui.setStatus(OVERVIEW, panels.flatMap((panel) => panel.summary() ?? []).join(" · "));
      dock?.redraw();
    };
    redrawPanels = redraw;
    panels.push(...panelsDrawnWith(ui, theme, redraw));
    redraw();
    return panels;
  };
  const panelsDrawnWith = (ui: Ui, theme: Paint, redraw: () => void): Panel[] => {
    const runsPanel = new RunsPanel(theme, {
      pipeline,
      notify: (message, level) => {
        process.stdout.write("\x07");
        ui.notify(message, level);
      },
      idleMs,
      watchMs: config.poll.watchSeconds * 1000,
      reports: reports.runs,
      showOutput: (title, text, onClose) => showOutput(ui, title, text, onClose),
      redraw,
    });
    const prsPanel = new PrsPanel(theme, {
      pullRequests: new PullRequests(config.prs, scopes, quickly, (why) => ui.notify(why, "error")),
      scopes,
      ask: askThrough(ui),
      idleMs,
      showRunsOf: (branch) => runsPanel.follow(branch),
      redraw,
    });
    const testsPanel = new TestsPanel(theme, {
      runners: testRunners,
      reports: reports.tests,
      showOutput: (title, text, onClose) => showOutput(ui, title, text, onClose),
      ask: askThrough(ui),
    });
    const programsPanel = new ProgramsPanel(theme, {
      programs,
      reports: reports.programs,
      showOutput: (title, text, onClose) => showOutput(ui, title, text, onClose),
      ask: askThrough(ui),
      openInBrowser,
    });
    programsPanel.reload();
    return [prsPanel, runsPanel, testsPanel, programsPanel];
  };
  const lazygitIn = (ui: Ui) =>
    openInTerminal(
      { name: "lazygit", ...config.lazygit },
      {
        inTmux: Boolean(process.env.TMUX),
        cwd: folders.cwd,
        exec,
        has: async (program) => (await exec("sh", ["-c", 'command -v "$1"', "sh", program])).code === 0,
        pause: pauseScreen(ui),
        spawn: (command, args) => holdTheTerminalWith(command, args, folders.cwd),
        notify: (message) => ui.notify(message, "error"),
      },
    );
  const toolCommands = [
    { key: config.keys.lazygit, does: "lazygit", fromAnywhere: "Open lazygit in this project", act: lazygitIn },
  ];
  const dockIn = (ui: Ui) =>
    (dock ??= new Dock(ui, {
      mode: preferences.mode,
      onMode: (mode) => preferences.rememberMode(mode),
      showKeys: (title, text) => void showOutput(ui, title, text),
      width: preferences.width,
      onWidth: (width) => preferences.rememberWidth(width),
      keys: config.keys,
      commands: toolCommands.map(({ key, does, act }) => ({ keys: key, does, act: () => void act(ui) })),
      panels: panelsIn(ui),
    }));

  for (const { name, does, parameters, answer } of buildProgramTools(programs)) {
    pi.registerTool({
      name,
      label: name,
      description: does,
      promptSnippet: does,
      parameters,
      execute: async (_callId, params) => ({ content: [{ type: "text", text: await answer(params) }], details: {} }),
    });
  }

  let stopFollowingFiles = () => {};

  pi.on("session_start", async (_event, ctx) => {
    const warn = (found: string[]) => {
      if (found.length) ctx.ui.notify(["devloop config:", ...found].join("\n"), "warning");
    };
    warn(problems);
    const reloadOnChange = (file: SettingsFile, written: { reload(): string[] }) => {
      const reload = () => warn(written.reload());
      return followFile(() => file.readModifiedAt(), reload, FOLLOW_FILES_EVERY_MS);
    };
    const following = [reloadOnChange(files.programs, programs), reloadOnChange(files.runners, testRunners)];
    stopFollowingFiles = () => {
      for (const stop of following) stop();
    };
    if (ctx.mode !== "tui") return;
    panelsIn(ctx.ui);
    if (config.openOnStart) dockIn(ctx.ui).toggle();
    await warnOfKeysThatCannotArrive(ctx.ui, config.keys, process.env.TMUX ? quickly() : undefined);
  });

  pi.on("session_shutdown", async () => {
    stopFollowingFiles();
    dock?.close();
    for (const panel of sessionsPanels ?? []) panel.stop();
    await programs.stopAll();
  });

  const fromAnywhere = (key: KeyId, description: string, act: (ui: Ui) => unknown) => {
    if (!typesNothingInTheChat(key)) return;
    pi.registerShortcut(key, {
      description,
      handler: async (ctx) => {
        if (ctx.mode === "tui") await act(ctx.ui);
      },
    });
  };
  const { keys } = config;

  for (const action of DOCK_ACTIONS) {
    fromAnywhere(keys[action.key], action.fromAnywhere, (ui) => action.act(dockIn(ui)));
  }
  for (const tool of toolCommands) fromAnywhere(tool.key, tool.fromAnywhere, tool.act);
}

const KEYS_THE_PANELS_USE = [WINDOW_KEYS, PRS_KEYS, RUNS_KEYS, TESTS_KEYS, PROGRAMS_KEYS]
  .flatMap((keys) => Object.values(keys))
  .filter((key) => key !== CONFIRM);

function findClashesWithPanelKeys(settings: Record<string, string>): string[] {
  return Object.entries(settings).flatMap(([action, key]) => {
    const clash = findClash(key, KEYS_THE_PANELS_USE);
    return clash ? [`keys.${action} (${key}) clashes with ${clash}, which the panels use`] : [];
  });
}
