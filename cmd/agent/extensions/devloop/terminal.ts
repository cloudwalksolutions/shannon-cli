import { spawn } from "node:child_process";
import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { describeFailure, type Exec } from "./command.ts";

export type Tool = { name: string; command: string[]; tmux: "split" | "popup" };

export type Ended = { error?: Error; code?: number | null; signal?: string | null };

export type Terminal = {
  inTmux: boolean;
  cwd: string;
  exec: Exec;
  has(program: string): Promise<boolean>;
  pause(run: () => Promise<Ended>): Promise<Ended>;
  spawn(command: string, args: string[]): Promise<Ended>;
  notify(message: string): void;
};

export async function openInTerminal(tool: Tool, terminal: Terminal): Promise<void> {
  const failure = terminal.inTmux ? await inTmux(tool, terminal) : await pausing(tool, terminal);
  if (failure) terminal.notify(failure);
}

const couldNotStart = (tool: Tool, why: string) => `Couldn't start ${tool.name}: ${why}`;

const TMUX = {
  split: (cwd: string) => ["split-window", "-h", "-c", cwd],
  popup: (cwd: string) => ["display-popup", "-E", "-w", "90%", "-h", "90%", "-d", cwd],
};

async function inTmux(tool: Tool, terminal: Terminal): Promise<string | undefined> {
  if (!(await terminal.has(tool.command[0]))) return couldNotStart(tool, "it is not installed");
  const result = await terminal.exec("tmux", [...TMUX[tool.tmux](terminal.cwd), ...tool.command]);
  return result.code === 0 ? undefined : couldNotStart(tool, describeFailure("tmux", result));
}

async function pausing(tool: Tool, terminal: Terminal): Promise<string | undefined> {
  const [command, ...args] = tool.command;
  const { error, code, signal } = await terminal.pause(() => terminal.spawn(command, args));
  if (error) return couldNotStart(tool, error.message);
  if (signal) return `${tool.name} was stopped by ${signal}`;
  return code ? `${tool.name} exited with ${code}` : undefined;
}

export function holdTheTerminalWith(command: string, args: string[], cwd: string): Promise<Ended> {
  return new Promise((ended) => {
    const tool = spawn(command, args, { cwd, stdio: "inherit" });
    tool.on("error", (error) => ended({ error }));
    tool.on("close", (code, signal) => ended({ code, signal }));
  });
}

export function pauseScreen(ui: Pick<ExtensionUIContext, "custom">): Terminal["pause"] {
  return (run) =>
    ui.custom<Ended>((tui, _theme, _keybindings, done) => {
      tui.stop();
      const takeTheScreenBack = (ended: Ended) => {
        tui.start();
        tui.requestRender(true);
        done(ended);
      };
      Promise.resolve()
        .then(run)
        .then(takeTheScreenBack, (error: Error) => takeTheScreenBack({ error }));
      return { render: () => [], invalidate: () => {} };
    });
}
