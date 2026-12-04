import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { type Layer, resolveConfig } from "./config.ts";
import { RunsDock } from "./dock.ts";
import { loadView } from "./feed.ts";

export type Folders = { agentDir: string; cwd: string };

const here: Folders = { agentDir: process.env.PI_CODING_AGENT_DIR ?? "", cwd: process.cwd() };

export default function (pi: ExtensionAPI, folders: Folders = here) {
  const { config, problems } = resolveConfig([
    readLayer(join(folders.agentDir, "devloop.json")),
    readLayer(join(folders.cwd, ".pi", "devloop.json")),
  ]);
  const exec = (command: string, args: string[]) => pi.exec(command, args, { cwd: folders.cwd });
  const provider = config.providers[config.runs.provider];
  let dock: RunsDock | undefined;

  pi.on("session_start", (_event, ctx) => {
    if (problems.length) ctx.ui.notify(`devloop config: ${problems.join("\n")}`, "warning");
  });

  pi.on("session_shutdown", () => dock?.close());

  const onDock = (key: string, description: string, act: (dock: RunsDock) => void) =>
    pi.registerShortcut(key as KeyId, {
      description,
      handler: async (ctx) => {
        if (ctx.mode !== "tui") return;
        dock ??= new RunsDock(ctx.ui, () => loadView(exec, provider), {
          everyMs: config.poll.idleSeconds * 1000,
          width: config.dock.width,
        });
        act(dock);
      },
    });

  onDock(config.keys.toggle, "Show or hide the runs panel", (dock) => dock.toggle());
  onDock(config.keys.focus, "Move the keyboard to the runs panel", (dock) => dock.focus());
}

function readLayer(path: string): Layer {
  return { path, text: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}
