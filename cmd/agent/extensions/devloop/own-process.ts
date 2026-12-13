import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { truncateOutput } from "./command.ts";

const KILL_AFTER_MS = 5000;
const SIGNAL_EXIT_CODE = 128;

type Options = {
  cwd?: string;
  env?: Record<string, string>;
  signal?: AbortSignal;
  killAfterMs?: number;
  onOutput?(output: string): void;
};

type ProcessResult = { stdout: string; stderr: string; code: number; signal?: string };

const runningChildren = new Set<ChildProcess>();

function signalProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch {
    return;
  }
}

export function killRunningChildren(): void {
  for (const child of runningChildren) signalProcessGroup(child, "SIGKILL");
}

process.on("exit", killRunningChildren);

export function runInProcessGroup(
  command: string,
  args: string[],
  options: Options = {},
): Promise<ProcessResult> {
  const { cwd, env, signal, killAfterMs = KILL_AFTER_MS, onOutput } = options;
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const appendOutput = (chunk: Buffer) => {
      output = truncateOutput(output + chunk.toString());
      onOutput?.(output);
    };
    const stop = () => {
      signalProcessGroup(child, "SIGTERM");
      killTimer = setTimeout(() => signalProcessGroup(child, "SIGKILL"), killAfterMs);
    };
    const finish = (result: ProcessResult) => {
      clearTimeout(killTimer);
      signal?.removeEventListener("abort", stop);
      runningChildren.delete(child);
      resolve(result);
    };
    runningChildren.add(child);
    child.stdout?.on("data", appendOutput);
    child.stderr?.on("data", appendOutput);
    child.on("error", (error) => {
      const isCwdMissing = cwd !== undefined && !existsSync(cwd);
      const message = isCwdMissing
        ? `There is no folder ${cwd} to run ${command} in`
        : error.message;
      finish({ stdout: output, stderr: message, code: 1 });
    });
    child.on("close", (code, exitSignal) =>
      finish({
        stdout: output,
        stderr: "",
        code: code ?? SIGNAL_EXIT_CODE,
        signal: exitSignal ?? undefined,
      }),
    );
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}
