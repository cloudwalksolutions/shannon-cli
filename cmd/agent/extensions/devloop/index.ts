import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ExtensionAPI, type ExtensionUIContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import type { Exec } from "./command.ts";
import { resolveConfig, scopesInOrder } from "./config.ts";
import { Dock } from "./dock.ts";
import { loadPrsView, loadRunsView } from "./feed.ts";
import type { Paint } from "./frame.ts";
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
import { TestsSection } from "./tests-section.ts";
import { toggle } from "./toggle.ts";

const QUICK_COMMAND_MS = 30_000;

type Folders = { agentDir: string; cwd: string };

type Ui = Pick<ExtensionUIContext, "custom" | "notify">;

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
  const tellAgentAbout = (panel: "tests" | "runs") =>
    toggle(saved.tellAgent?.[panel] ?? config[panel].tellAgent, (on) =>
      saveState(statePath, { tellAgent: { [panel]: on } }),
    );
  const tellAgent = { tests: tellAgentAbout("tests"), runs: tellAgentAbout("runs") };
  const tell = (content: string) =>
    pi.sendMessage({ customType: "devloop", content, display: true }, { deliverAs: "nextTurn" });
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
        tell,
        idleMs,
        watchMs: config.poll.watchSeconds * 1000,
        tellAgent: tellAgent.runs,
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
        runTest: (runner, signal) => runRunner(exec, runner, signal),
        tell,
        showOutput: (title, text) => showOutput(ui, title, text),
        runners,
        tellAgent: tellAgent.tests,
        changed,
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
      width: saved.width ?? Number.parseFloat(config.dock.width),
      onWidth: (width) => saveState(statePath, { width }),
      keys: config.keys,
      lazygit: () => void lazygitIn(ui),
      sections: sectionsIn(ui),
    }));

  pi.on("session_start", (_event, ctx) => {
    if (problems.length) ctx.ui.notify(["devloop config:", ...problems].join("\n"), "warning");
    if (config.openOnStart && ctx.mode === "tui") dockIn(ctx.ui).toggle();
  });

  pi.on("session_shutdown", () => dock?.close());

  const onDock = (key: KeyId, description: string, act: (dock: Dock) => void) => {
    if (!worksAnywhere(key)) return;
    pi.registerShortcut(key, {
      description,
      handler: async (ctx) => {
        if (ctx.mode === "tui") act(dockIn(ctx.ui));
      },
    });
  };

  onDock(config.keys.toggle, "Show or hide devloop's PR, runs and tests panels", (dock) => dock.toggle());
  onDock(config.keys.focus, "Move the keyboard to devloop's panels, or to the next one", (dock) => dock.focus());
  onDock(config.keys.narrower, "Make devloop's panels narrower", (dock) => dock.narrower());
  onDock(config.keys.wider, "Make devloop's panels wider", (dock) => dock.wider());

  pi.registerShortcut(config.keys.lazygit, {
    description: "Open lazygit in this project",
    handler: async (ctx) => {
      if (ctx.mode === "tui") await lazygitIn(ctx.ui);
    },
  });
}

const worksAnywhere = (key: KeyId) => key.includes("+");

function readFile(path: string): JsonFile {
  return { path, text: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}
