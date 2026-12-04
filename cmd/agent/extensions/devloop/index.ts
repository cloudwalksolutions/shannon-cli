import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { type Layer, resolveConfig } from "./config.ts";
import { Dock, type DockUi } from "./dock.ts";
import { loadPrsView, loadView } from "./feed.ts";
import { openPr, type Pr } from "./prs.ts";
import { loadState, saveState } from "./state.ts";

export type Folders = { agentDir: string; cwd: string };

export default function (pi: ExtensionAPI, folders: Folders = { agentDir: getAgentDir(), cwd: process.cwd() }) {
  const { config, problems } = resolveConfig([
    readLayer(join(folders.agentDir, "devloop.json")),
    readLayer(join(folders.cwd, ".pi", "devloop.json")),
  ]);
  const exec = (command: string, args: string[]) => pi.exec(command, args, { cwd: folders.cwd });
  const provider = config.providers[config.runs.provider];
  const statePath = join(folders.agentDir, "devloop-state.json");
  const { prs } = config;
  const feeds = {
    prs: (scope: string) => loadPrsView(exec, prs, prs.scopes[scope]),
    runs: (branch?: string) => loadView(exec, provider, branch),
    open: (pr: Pr) => void openPr(exec, prs, pr),
  };
  let dock: Dock | undefined;
  const dockIn = (ui: DockUi) =>
    (dock ??= new Dock(ui, feeds, {
      everyMs: config.poll.idleSeconds * 1000,
      scopes: [prs.scope, ...Object.keys(prs.scopes).filter((scope) => scope !== prs.scope)],
      width: loadState(statePath).width ?? Number.parseFloat(config.dock.width),
      onWidth: (width) => saveState(statePath, { width }),
      keys: config.keys,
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

  onDock(config.keys.toggle, "Show or hide the PR and runs panels", (dock) => dock.toggle());
  onDock(config.keys.focus, "Move the keyboard to the PR and runs panels", (dock) => dock.focus());
  onDock(config.keys.narrower, "Make the PR and runs panels narrower", (dock) => dock.narrower());
  onDock(config.keys.wider, "Make the PR and runs panels wider", (dock) => dock.wider());
}

function readLayer(path: string): Layer {
  return { path, text: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}
