import { type Static, Type } from "typebox";
import { type Exec, newest } from "./command.ts";

export const RunnerSchema = Type.Object({
  name: Type.String({ minLength: 1 }),
  command: Type.Array(Type.String(), { minItems: 1 }),
  cwd: Type.Optional(Type.String()),
});

export type Runner = Static<typeof RunnerSchema>;

export type Result = { status: "pass" | "fail" | "stopped"; output: string; ms: number };

export const commandAsTyped = (runner: Runner) => runner.command.join(" ");

export function runnerTyped(name: string, command: string, folder: string, before?: Runner): Runner {
  const cwd = folder.trim();
  const unchanged = before !== undefined && command === commandAsTyped(before);
  const parts = unchanged ? before.command : command.split(/\s+/).filter(Boolean);
  return { name: name.trim(), command: parts, ...(cwd && { cwd }) };
}

export async function runRunner(exec: Exec, runner: Runner, signal?: AbortSignal): Promise<Result> {
  const [command, ...args] = runner.command;
  const started = Date.now();
  try {
    const result = await exec(command, args, { cwd: runner.cwd, signal });
    const output = newest(result.stdout + result.stderr);
    return { status: result.code === 0 ? "pass" : "fail", output, ms: Date.now() - started };
  } catch (error) {
    return { status: "fail", output: (error as Error).message, ms: Date.now() - started };
  }
}
