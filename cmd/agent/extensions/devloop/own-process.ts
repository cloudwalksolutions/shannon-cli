import { type ChildProcess, spawn } from "node:child_process";
import { newest } from "./command.ts";

const FORCE_AFTER_MS = 5000;
const SIGNALLED = 128;

type Options = { cwd?: string; signal?: AbortSignal; forceAfterMs?: number };

type Ended = { stdout: string; stderr: string; code: number };

const stillRunning = new Set<ChildProcess>();

function signalItsGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch {
    return;
  }
}

export function stopEverythingStillRunning(): void {
  for (const child of stillRunning) signalItsGroup(child, "SIGKILL");
}

process.on("exit", stopEverythingStillRunning);

export function runInItsOwnGroup(command: string, args: string[], options: Options = {}): Promise<Ended> {
  const { cwd, signal, forceAfterMs = FORCE_AFTER_MS } = options;
  return new Promise((ended) => {
    const child = spawn(command, args, {
      cwd,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let printed = "";
    let forcing: ReturnType<typeof setTimeout> | undefined;
    const keepItsEnd = (chunk: Buffer) => {
      printed = newest(printed + chunk.toString());
    };
    const stop = () => {
      signalItsGroup(child, "SIGTERM");
      forcing = setTimeout(() => signalItsGroup(child, "SIGKILL"), forceAfterMs);
    };
    const endWith = (result: Ended) => {
      clearTimeout(forcing);
      signal?.removeEventListener("abort", stop);
      stillRunning.delete(child);
      ended(result);
    };
    stillRunning.add(child);
    child.stdout?.on("data", keepItsEnd);
    child.stderr?.on("data", keepItsEnd);
    child.on("error", (error) => endWith({ stdout: printed, stderr: error.message, code: 1 }));
    child.on("close", (code) => endWith({ stdout: printed, stderr: "", code: code ?? SIGNALLED }));
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}
