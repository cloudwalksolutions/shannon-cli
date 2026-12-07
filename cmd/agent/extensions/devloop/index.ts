import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ExtensionAPI, type ExtensionUIContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { askThrough } from "./ask.ts";
import type { Exec } from "./command.ts";
import { resolveConfig, SHIPPED_SCOPES } from "./config.ts";
import { DOCK_ACTIONS, Dock } from "./dock.ts";
import { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import { findClash, needsExtendedKeys, typesNothingInTheChat } from "./key.ts";
import { sendsExtendedKeys, terminalIn, whatToDoAbout } from "./key-support.ts";
import { showOutput } from "./output.ts";
import { runInItsOwnGroup } from "./own-process.ts";
import { CONFIRM, type Panel } from "./panel.ts";
import { Pipeline } from "./pipeline.ts";
import { Preferences } from "./preferences.ts";
import { PRS_KEYS, PrsPanel } from "./prs-panel.ts";
import { PullRequests } from "./pull-requests.ts";
import { runRunner } from "./runners.ts";
import { RunnersFile } from "./runners-file.ts";
import { RUNS_KEYS, RunsPanel } from "./runs-panel.ts";
import type { JsonFile } from "./schema.ts";
import { Scopes } from "./scopes.ts";
import { ScopesFile } from "./scopes-file.ts";
import { type Ended, openInTerminal, pauseScreen } from "./terminal.ts";
import { TestRunners } from "./test-runners.ts";
import { TESTS_KEYS, TestsPanel } from "./tests-panel.ts";
import { WINDOW_KEYS } from "./window.ts";

const QUICK_COMMAND_MS = 30_000;

type Folders = { agentDir: string; cwd: string };

const OVERVIEW = "devloop";

type Ui = Pick<
  ExtensionUIContext,
  "custom" | "notify" | "setWidget" | "setStatus" | "theme" | "input" | "editor" | "confirm"
>;

export default function (pi: ExtensionAPI, folders: Folders = { agentDir: getAgentDir(), cwd: process.cwd() }) {
  const yourSettings = readFile(join(folders.agentDir, "devloop.json"));
  const projectsSettings = readFile(join(folders.cwd, ".pi", "devloop.json"));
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
  const runnersFile = new RunnersFile(join(folders.cwd, ".pi", "test-runners.json"));
  const { runners, problems: runnerProblems } = runnersFile.load();
  const problems = [...configProblems, ...runnerProblems, ...findClashesWithPanelKeys(config.keys)];
  const exec: Exec = (command, args, { cwd = ".", signal, timeout } = {}) =>
    pi.exec(command, args, { cwd: resolve(folders.cwd, cwd), signal, timeout });
  const inAGroupOfItsOwn: Exec = (command, args, { cwd = ".", signal } = {}) =>
    runInItsOwnGroup(command, args, { cwd: resolve(folders.cwd, cwd), signal });
  const quickly = (signal?: AbortSignal): Exec => {
    return (command, args) => exec(command, args, { signal, timeout: QUICK_COMMAND_MS });
  };
  const pipeline = new Pipeline(config.providers[config.runs.provider], quickly);
  const preferences = new Preferences(join(folders.agentDir, "devloop-state.json"), config);
  const idleMs = config.poll.idleSeconds * 1000;
  const tell = (content: string) =>
    pi.sendMessage({ customType: "devloop", content, display: true }, { deliverAs: "nextTurn" });
  const reportsOf = (panel: "tests" | "runs") => {
    const remember = (on: boolean) => preferences.rememberTelling(panel, on);
    return new FailureReports(preferences.tellsAgentAbout(panel), { send: tell, remember });
  };
  const reports = { tests: reportsOf("tests"), runs: reportsOf("runs") };
  let dock: Dock | undefined;
  let sessionsPanels: Panel[] | undefined;
  const panelsIn = (ui: Ui) => (sessionsPanels ??= panelsShownThrough(ui));
  const panelsShownThrough = (ui: Ui): Panel[] => {
    const theme: Paint = { fg: (...text) => ui.theme.fg(...text), bg: (...text) => ui.theme.bg(...text) };
    const panels: Panel[] = [];
    const redraw = () => {
      ui.setStatus(OVERVIEW, panels.flatMap((panel) => panel.summary() ?? []).join(" · "));
      dock?.redraw();
    };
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
      runners: new TestRunners(runners, {
        run: (runner, signal) => runRunner(inAGroupOfItsOwn, runner, signal),
        reports: reports.tests,
        redraw,
        now: Date.now,
        file: runnersFile,
      }),
      showOutput: (title, text) => showOutput(ui, title, text),
      ask: askThrough(ui),
    });
    return [prsPanel, runsPanel, testsPanel];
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
  const dockIn = (ui: Ui) =>
    (dock ??= new Dock(ui, {
      mode: preferences.mode,
      onMode: (mode) => preferences.rememberMode(mode),
      showKeys: (title, text) => void showOutput(ui, title, text),
      width: preferences.width,
      onWidth: (width) => preferences.rememberWidth(width),
      keys: config.keys,
      commands: [{ keys: config.keys.lazygit, does: "lazygit", act: () => void lazygitIn(ui) }],
      panels: panelsIn(ui),
    }));

  const warnOfKeysThatCannotArrive = async (ui: Ui) => {
    const unsent = Object.entries(config.keys).filter(([, key]) => needsExtendedKeys(key));
    const tmux = process.env.TMUX ? quickly() : undefined;
    if (!unsent.length || (await sendsExtendedKeys(await terminalIn(ui), tmux))) return;
    ui.notify(whatToDoAbout(unsent, config.keys.toggle, tmux !== undefined), "warning");
  };

  pi.on("session_start", async (_event, ctx) => {
    if (problems.length) ctx.ui.notify(["devloop config:", ...problems].join("\n"), "warning");
    if (ctx.mode === "tui") panelsIn(ctx.ui);
    if (config.openOnStart && ctx.mode === "tui") dockIn(ctx.ui).toggle();
    if (ctx.mode === "tui") await warnOfKeysThatCannotArrive(ctx.ui);
  });

  pi.on("session_shutdown", () => {
    dock?.close();
    for (const panel of sessionsPanels ?? []) panel.stop();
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
  fromAnywhere(keys.lazygit, "Open lazygit in this project", lazygitIn);
}

const KEYS_THE_PANELS_USE = [WINDOW_KEYS, PRS_KEYS, RUNS_KEYS, TESTS_KEYS]
  .flatMap((keys) => Object.values(keys))
  .filter((key) => key !== CONFIRM);

function findClashesWithPanelKeys(settings: Record<string, string>): string[] {
  return Object.entries(settings).flatMap(([action, key]) => {
    const clash = findClash(key, KEYS_THE_PANELS_USE);
    return clash ? [`keys.${action} (${key}) clashes with ${clash}, which the panels use`] : [];
  });
}

function holdTheTerminalWith(command: string, args: string[], cwd: string): Promise<Ended> {
  return new Promise((ended) => {
    const tool = spawn(command, args, { cwd, stdio: "inherit" });
    tool.on("error", (error) => ended({ error }));
    tool.on("close", (code, signal) => ended({ code, signal }));
  });
}

function readFile(path: string): JsonFile {
  if (!existsSync(path)) return { path };
  try {
    return { path, text: readFileSync(path, "utf8") };
  } catch (error) {
    return { path, unreadable: (error as Error).message };
  }
}
