import { type Static, Type } from "typebox";
import { type Exec, isPlainText, newest } from "./command.ts";
import { closed } from "./schema.ts";

export const RunnerSchema = closed({
  name: Type.String(),
  command: Type.Array(Type.String()),
  cwd: Type.Optional(Type.String()),
});

export type Runner = Static<typeof RunnerSchema>;

export function whatIsWrongWith({ name, command }: Runner, others: Runner[]): string | undefined {
  if (!name.trim()) return "A runner needs a name";
  if (!isPlainText(name)) return "A runner's name must be plain text on one line";
  if (!command[0]?.trim()) return "A runner needs a command";
  if (others.some((other) => other.name === name)) return `There is already a runner called ${name}`;
  return undefined;
}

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
