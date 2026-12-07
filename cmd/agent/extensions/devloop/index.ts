import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ExtensionAPI, type ExtensionUIContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { askThrough } from "./ask.ts";
import type { Exec } from "./command.ts";
import { resolveConfig } from "./config.ts";
import { Dock } from "./dock.ts";
import { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import { hasModifier, needsExtendedKeys } from "./key.ts";
import { sendsExtendedKeys, terminalIn, whatToDoAbout } from "./key-support.ts";
import { showOutput } from "./output.ts";
import type { Panel } from "./panel.ts";
import { Pipeline } from "./pipeline.ts";
import { Preferences } from "./preferences.ts";
import { PrsPanel } from "./prs-panel.ts";
import { PullRequests } from "./pull-requests.ts";
import { runRunner } from "./runners.ts";
import { RunnersFile } from "./runners-file.ts";
import { RunsPanel } from "./runs-panel.ts";
import type { JsonFile } from "./schema.ts";
import { Scopes } from "./scopes.ts";
import { ScopesFile } from "./scopes-file.ts";
import { openInTerminal, pauseScreen } from "./terminal.ts";
import { TestRunners } from "./test-runners.ts";
import { TestsPanel } from "./tests-panel.ts";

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
  const { config, problems: configProblems } = resolveConfig([
    yourSettings,
    { ...projectsSettings, fromProject: true },
  ]);
  const yourScopes = new ScopesFile(yourSettings.path);
  const scopes = new Scopes(
    config.prs.scope,
    resolveConfig([]).config.prs.scopes,
    yourScopes.scopes(),
    (yours) => yourScopes.keep(yours),
    new ScopesFile(projectsSettings.path).scopes(),
  );
  const runnersFile = new RunnersFile(join(folders.cwd, ".pi", "test-runners.json"));
  const { runners, problems: runnerProblems } = runnersFile.load();
  const problems = [...configProblems, ...runnerProblems];
  const exec: Exec = (command, args, { cwd = ".", signal, timeout } = {}) =>
    pi.exec(command, args, { cwd: resolve(folders.cwd, cwd), signal, timeout });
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
  let redrawTheWindow = () => {};
  let sessionsPanels: Panel[] | undefined;
  const panelsIn = (ui: Ui) => (sessionsPanels ??= panelsShownThrough(ui));
  const panelsShownThrough = (ui: Ui): Panel[] => {
    const theme: Paint = { fg: (...text) => ui.theme.fg(...text), bg: (...text) => ui.theme.bg(...text) };
    const panels: Panel[] = [];
    const redraw = () => {
      ui.setStatus(OVERVIEW, panels.flatMap((panel) => panel.summary() ?? []).join(" · "));
      redrawTheWindow();
    };
    panels.push(...panelsDrawnWith(ui, theme, redraw));
    redraw();
    return panels;
  };
  const panelsDrawnWith = (ui: Ui, theme: Paint, redraw: () => void): Panel[] => {
    const reloadAll = () => {
      prsPanel.reload();
      runsPanel.reload();
    };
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
      reloadAll,
      redraw,
    });
    const prsPanel = new PrsPanel(theme, {
      pullRequests: new PullRequests(config.prs, scopes, quickly, (why) => ui.notify(why, "error")),
      scopes,
      ask: askThrough(ui),
      idleMs,
      showRunsOf: (branch) => runsPanel.follow(branch),
      reloadAll,
      redraw,
    });
    const testsPanel = new TestsPanel(theme, {
      runners: new TestRunners(runners, {
        run: (runner, signal) => runRunner(exec, runner, signal),
        reports: reports.tests,
        redraw,
        now: Date.now,
        file: runnersFile,
      }),
      reports: reports.tests,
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
        pause: pauseScreen(ui),
        spawn: (command, args) => spawnSync(command, args, { cwd: folders.cwd, stdio: "inherit" }).error,
        notify: (message) => ui.notify(message, "error"),
      },
    );
  let dock: Dock | undefined;
  const dockIn = (ui: Ui) =>
    (dock ??= new Dock(ui, {
      mode: preferences.mode,
      onMode: (mode) => preferences.rememberMode(mode),
      showKeys: (title, text) => void showOutput(ui, title, text),
      width: preferences.width,
      onWidth: (width) => preferences.rememberWidth(width),
      keys: config.keys,
      commands: [{ keys: config.keys.lazygit, does: "lazygit", act: () => void lazygitIn(ui) }],
      panels: (_theme, redraw) => {
        redrawTheWindow = redraw;
        return panelsIn(ui);
      },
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
    if (!hasModifier(key)) return;
    pi.registerShortcut(key, {
      description,
      handler: async (ctx) => {
        if (ctx.mode === "tui") await act(ctx.ui);
      },
    });
  };
  const { keys } = config;

  fromAnywhere(keys.toggle, "Show or hide devloop's PR, runs and tests panels", (ui) => dockIn(ui).toggle());
  fromAnywhere(keys.focus, "Move the keyboard to devloop's panels, or hide them", (ui) => dockIn(ui).focus());
  fromAnywhere(keys.narrower, "Make devloop's panels narrower", (ui) => dockIn(ui).narrower());
  fromAnywhere(keys.wider, "Make devloop's panels wider", (ui) => dockIn(ui).wider());
  fromAnywhere(keys.mode, "Change where devloop's panels sit", (ui) => dockIn(ui).nextMode());
  fromAnywhere(keys.lazygit, "Open lazygit in this project", lazygitIn);
}

function readFile(path: string): JsonFile {
  return { path, text: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}
