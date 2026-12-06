import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ExtensionAPI, type ExtensionUIContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import type { Exec } from "./command.ts";
import { hasModifier, needsExtendedKeys, resolveConfig, scopesInOrder } from "./config.ts";
import { Dock } from "./dock.ts";
import { FailureReports } from "./failure-reports.ts";
import { loadPrsView, loadRunsView } from "./feed.ts";
import type { Paint } from "./frame.ts";
import { sendsExtendedKeys, terminalIn, whatToDoAbout } from "./key-support.ts";
import { showOutput } from "./output.ts";
import { openPr } from "./prs.ts";
import { PrsSection } from "./prs-section.ts";
import { readRunners, runRunner } from "./runners.ts";
import { runLogs } from "./runs.ts";
import { RunsSection } from "./runs-section.ts";
import type { JsonFile } from "./schema.ts";
import type { Section } from "./section.ts";
import { loadState, saveState } from "./state.ts";
import { openInTerminal, pauseScreen } from "./terminal.ts";
import { TestRunners } from "./test-runners.ts";
import { TestsSection } from "./tests-section.ts";
import { toggle } from "./toggle.ts";

const QUICK_COMMAND_MS = 30_000;

type Folders = { agentDir: string; cwd: string };

type Ui = Pick<ExtensionUIContext, "custom" | "notify" | "setWidget">;

export default function (pi: ExtensionAPI, folders: Folders = { agentDir: getAgentDir(), cwd: process.cwd() }) {
  const { config, problems: configProblems } = resolveConfig([
    readFile(join(folders.agentDir, "devloop.json")),
    { ...readFile(join(folders.cwd, ".pi", "devloop.json")), fromProject: true },
  ]);
  const { runners, problems: runnerProblems } = readRunners(readFile(join(folders.cwd, ".pi", "test-runners.json")));
  const problems = [...configProblems, ...runnerProblems];
  const exec: Exec = (command, args, { cwd = ".", signal, timeout } = {}) =>
    pi.exec(command, args, { cwd: resolve(folders.cwd, cwd), signal, timeout });
  const quickly = (signal?: AbortSignal): Exec => {
    return (command, args) => exec(command, args, { signal, timeout: QUICK_COMMAND_MS });
  };
  const provider = config.providers[config.runs.provider];
  const { logs } = provider;
  const whyNot = (error: Error) => error.message;
  const statePath = join(folders.agentDir, "devloop-state.json");
  const saved = loadState(statePath);
  const { prs } = config;
  const idleMs = config.poll.idleSeconds * 1000;
  const tell = (content: string) =>
    pi.sendMessage({ customType: "devloop", content, display: true }, { deliverAs: "nextTurn" });
  const reportsOf = (panel: "tests" | "runs") => {
    const remember = (on: boolean) => saveState(statePath, { tellAgent: { [panel]: on } });
    return new FailureReports(toggle(saved.tellAgent?.[panel] ?? config[panel].tellAgent, remember), tell);
  };
  const reports = { tests: reportsOf("tests"), runs: reportsOf("runs") };
  const sectionsIn =
    (ui: Ui) =>
    (theme: Paint, changed: () => void): Section[] => {
      const refresh = () => {
        prsSection.refresh();
        runsSection.refresh();
      };
      const runsSection = new RunsSection(theme, {
        loadRuns: (branch, signal) => loadRunsView(quickly(signal), provider, branch),
        notify: (message, level) => {
          process.stdout.write("\x07");
          ui.notify(message, level);
        },
        idleMs,
        watchMs: config.poll.watchSeconds * 1000,
        reports: reports.runs,
        loadLogs: logs && ((run, signal) => runLogs(quickly(signal), logs, run.id).catch(whyNot)),
        showOutput: (title, text, onClose) => showOutput(ui, title, text, onClose),
        refresh,
        changed,
      });
      const prsSection = new PrsSection(theme, {
        loadPrs: (scope, signal) => loadPrsView(quickly(signal), prs, prs.scopes[scope]),
        openPr: (pr) =>
          void openPr(quickly(), prs, pr).catch((error: Error) =>
            ui.notify(`Couldn't open PR #${pr.id}: ${error.message}`, "error"),
          ),
        scopes: scopesInOrder(prs),
        idleMs,
        onChosen: (branch) => runsSection.follow(branch),
        refresh,
        changed,
      });
      const testsSection = new TestsSection(theme, {
        runners: new TestRunners(runners, {
          run: (runner, signal) => runRunner(exec, runner, signal),
          reports: reports.tests,
          changed,
          now: Date.now,
        }),
        reports: reports.tests,
        showOutput: (title, text) => showOutput(ui, title, text),
      });
      return [prsSection, runsSection, testsSection];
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
      mode: saved.mode ?? config.dock.mode,
      onMode: (mode) => saveState(statePath, { mode }),
      showKeys: (title, text) => void showOutput(ui, title, text),
      width: saved.width ?? Number.parseFloat(config.dock.width),
      onWidth: (width) => saveState(statePath, { width }),
      keys: config.keys,
      lazygit: () => void lazygitIn(ui),
      sections: sectionsIn(ui),
    }));

  const warnOfKeysThatCannotArrive = async (ui: Ui) => {
    const unsent = Object.entries(config.keys).filter(([, key]) => needsExtendedKeys(key));
    const tmux = process.env.TMUX ? quickly() : undefined;
    if (!unsent.length || (await sendsExtendedKeys(await terminalIn(ui), tmux))) return;
    ui.notify(whatToDoAbout(unsent, config.keys.toggle, tmux !== undefined), "warning");
  };

  pi.on("session_start", async (_event, ctx) => {
    if (problems.length) ctx.ui.notify(["devloop config:", ...problems].join("\n"), "warning");
    if (config.openOnStart && ctx.mode === "tui") dockIn(ctx.ui).toggle();
    if (ctx.mode === "tui") await warnOfKeysThatCannotArrive(ctx.ui);
  });

  pi.on("session_shutdown", () => dock?.close());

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
  fromAnywhere(keys.lazygit, "Open lazygit in this project", lazygitIn);
}

function readFile(path: string): JsonFile {
  return { path, text: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}
