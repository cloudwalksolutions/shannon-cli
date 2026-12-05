import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { type Exec, whyItFailed } from "./command.ts";

export type Tool = { name: string; command: string[]; tmux: "split" | "popup" };

export type Terminal = {
  inTmux: boolean;
  cwd: string;
  exec: Exec;
  pause(run: () => Error | undefined): Promise<Error | undefined>;
  spawn(command: string, args: string[]): Error | undefined;
  notify(message: string): void;
};

export async function openInTerminal(tool: Tool, terminal: Terminal): Promise<void> {
  const error = terminal.inTmux ? await inTmux(tool, terminal) : await pausing(tool, terminal);
  if (error) terminal.notify(`Couldn't start ${tool.name}: ${error}`);
}

const TMUX = {
  split: (cwd: string) => ["split-window", "-h", "-c", cwd],
  popup: (cwd: string) => ["display-popup", "-E", "-w", "90%", "-h", "90%", "-d", cwd],
};

async function inTmux(tool: Tool, terminal: Terminal): Promise<string | undefined> {
  const result = await terminal.exec("tmux", [...TMUX[tool.tmux](terminal.cwd), ...tool.command]);
  return result.code === 0 ? undefined : whyItFailed("tmux", result);
}

async function pausing(tool: Tool, terminal: Terminal): Promise<string | undefined> {
  const [command, ...args] = tool.command;
  return (await terminal.pause(() => terminal.spawn(command, args)))?.message;
}

export function pauseScreen(ui: Pick<ExtensionUIContext, "custom">): Terminal["pause"] {
  return (run) =>
    ui.custom<Error | undefined>((tui, _theme, _keybindings, done) => {
      tui.stop();
      const error = run();
      tui.start();
      tui.requestRender(true);
      done(error);
      return { render: () => [], invalidate: () => {} };
    });
}
