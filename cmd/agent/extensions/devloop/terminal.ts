import { spawn } from "node:child_process";
import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { describeFailure, type Exec } from "./command.ts";

export type Tool = { name: string; command: string[]; tmux: "split" | "popup" };

export type SpawnResult = { error?: Error; code?: number | null; signal?: string | null };

export type Terminal = {
  isInTmux: boolean;
  cwd: string;
  exec: Exec;
  hasProgram(program: string): Promise<boolean>;
  pauseScreen(run: () => Promise<SpawnResult>): Promise<SpawnResult>;
  spawn(command: string, args: string[]): Promise<SpawnResult>;
  notify(message: string): void;
};

export async function openInTerminal(tool: Tool, terminal: Terminal): Promise<void> {
  const failure = terminal.isInTmux ? await openInTmux(tool, terminal) : await openInForeground(tool, terminal);
  if (failure) terminal.notify(failure);
}

const formatStartFailure = (tool: Tool, reason: string) => `Couldn't start ${tool.name}: ${reason}`;

const TMUX_ARGS = {
  split: (cwd: string) => ["split-window", "-h", "-c", cwd],
  popup: (cwd: string) => ["display-popup", "-E", "-w", "90%", "-h", "90%", "-d", cwd],
};

async function openInTmux(tool: Tool, terminal: Terminal): Promise<string | undefined> {
  if (!(await terminal.hasProgram(tool.command[0]))) return formatStartFailure(tool, "it is not installed");
  const result = await terminal.exec("tmux", [...TMUX_ARGS[tool.tmux](terminal.cwd), ...tool.command]);
  return result.code === 0 ? undefined : formatStartFailure(tool, describeFailure("tmux", result));
}

async function openInForeground(tool: Tool, terminal: Terminal): Promise<string | undefined> {
  const [command, ...args] = tool.command;
  const { error, code, signal } = await terminal.pauseScreen(() => terminal.spawn(command, args));
  if (error) return formatStartFailure(tool, error.message);
  if (signal) return `${tool.name} was stopped by ${signal}`;
  return code ? `${tool.name} exited with ${code}` : undefined;
}

export function spawnInTerminal(command: string, args: string[], cwd: string): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const tool = spawn(command, args, { cwd, stdio: "inherit" });
    tool.on("error", (error) => resolve({ error }));
    tool.on("close", (code, signal) => resolve({ code, signal }));
  });
}

export function buildScreenPause(ui: Pick<ExtensionUIContext, "custom">): Terminal["pauseScreen"] {
  return (run) =>
    ui.custom<SpawnResult>((tui, _theme, _keybindings, done) => {
      tui.stop({ preserveScreen: true });
      const resumeScreen = (result: SpawnResult) => {
        tui.start();
        tui.requestRender(true);
        done(result);
      };
      Promise.resolve()
        .then(run)
        .then(resumeScreen, (error: Error) => resumeScreen({ error }));
      return { render: () => [], invalidate: () => {} };
    });
}
