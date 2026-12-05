import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ExtensionAPI, type ExtensionUIContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { type Layer, resolveConfig } from "./config.ts";
import { Dock } from "./dock.ts";
import { loadPrsView, loadView } from "./feed.ts";
import { openLazygit, pauseScreen } from "./lazygit.ts";
import { openPr, type Pr } from "./prs.ts";
import { type RunExec, type Runner, readRunners, runRunner } from "./runners.ts";
import { loadState, saveState } from "./state.ts";

export type Folders = { agentDir: string; cwd: string };

type Ui = Pick<ExtensionUIContext, "custom" | "notify">;

export default function (pi: ExtensionAPI, folders: Folders = { agentDir: getAgentDir(), cwd: process.cwd() }) {
  const { config, problems: configProblems } = resolveConfig([
    readLayer(join(folders.agentDir, "devloop.json")),
    readLayer(join(folders.cwd, ".pi", "devloop.json")),
  ]);
  const { runners, problems: runnerProblems } = readRunners(readLayer(join(folders.cwd, ".pi", "test-runners.json")));
  const problems = [...configProblems, ...runnerProblems];
  const exec = (command: string, args: string[]) => pi.exec(command, args, { cwd: folders.cwd });
  const runExec: RunExec = (command, args, { cwd = ".", signal }) =>
    pi.exec(command, args, { cwd: resolve(folders.cwd, cwd), signal });
  const provider = config.providers[config.runs.provider];
  const statePath = join(folders.agentDir, "devloop-state.json");
  const { prs } = config;
  const feeds = {
    prs: (scope: string) => loadPrsView(exec, prs, prs.scopes[scope]),
    runs: (branch?: string) => loadView(exec, provider, branch),
    open: (pr: Pr) => void openPr(exec, prs, pr),
    run: (runner: Runner, signal: AbortSignal) => runRunner(runExec, runner, signal),
    tell: (content: string) => pi.sendMessage({ customType: "devloop", content, display: true }, { deliverAs: "nextTurn" }),
  };
  const lazygitIn = (ui: Ui) =>
    openLazygit(config.lazygit, {
      inTmux: Boolean(process.env.TMUX),
      cwd: folders.cwd,
      exec,
      pause: pauseScreen(ui),
      spawn: (command, args) => spawnSync(command, args, { cwd: folders.cwd, stdio: "inherit" }).error,
      notify: (message) => ui.notify(message, "error"),
    });
  let dock: Dock | undefined;
  const saved = loadState(statePath).tellAgent;
  const dockIn = (ui: Ui) =>
    (dock ??= new Dock(ui, { ...feeds, notify: (message, level) => ring(ui, message, level) }, {
      everyMs: config.poll.idleSeconds * 1000,
      watchMs: config.poll.watchSeconds * 1000,
      scopes: [prs.scope, ...Object.keys(prs.scopes).filter((scope) => scope !== prs.scope)],
      width: loadState(statePath).width ?? Number.parseFloat(config.dock.width),
      onWidth: (width) => saveState(statePath, { width }),
      keys: config.keys,
      lazygit: () => void lazygitIn(ui),
      runners,
      tellAgent: {
        tests: saved?.tests ?? config.tests.tellAgent,
        runs: saved?.runs ?? config.runs.tellAgent,
      },
      onTellAgent: (tellAgent) => saveState(statePath, { tellAgent }),
    }));

  pi.on("session_start", (_event, ctx) => {
    if (problems.length) ctx.ui.notify(`devloop config: ${problems.join("\n")}`, "warning");
    if (config.openOnStart && ctx.mode === "tui") dockIn(ctx.ui).toggle();
  });

  pi.on("session_shutdown", () => dock?.close());

  const onDock = (key: string, description: string, act: (dock: Dock) => void) =>
    pi.registerShortcut(key as KeyId, {
      description,
      handler: async (ctx) => {
        if (ctx.mode === "tui") act(dockIn(ctx.ui));
      },
    });

  onDock(config.keys.toggle, "Show or hide devloop's PR, runs and tests panels", (dock) => dock.toggle());
  onDock(config.keys.focus, "Move the keyboard to devloop's panels, or to the next one", (dock) => dock.focus());
  onDock(config.keys.narrower, "Make devloop's panels narrower", (dock) => dock.narrower());
  onDock(config.keys.wider, "Make devloop's panels wider", (dock) => dock.wider());

  pi.registerShortcut(config.keys.lazygit as KeyId, {
    description: "Open lazygit in this project",
    handler: async (ctx) => {
      if (ctx.mode === "tui") await lazygitIn(ctx.ui);
    },
  });
}

function ring(ui: Ui, message: string, level: "info" | "error"): void {
  process.stdout.write("\x07");
  ui.notify(message, level);
}

function readLayer(path: string): Layer {
  return { path, text: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}
