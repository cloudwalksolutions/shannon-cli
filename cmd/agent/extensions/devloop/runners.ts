import { type Static, Type } from "typebox";
import { type Exec, newest } from "./command.ts";
import { closed } from "./schema.ts";
import { NameRules } from "./text.ts";
import { splitTypedCommand } from "./typed-command.ts";

const RUNNER_NAMES = new NameRules("runner");

export const RunnerSchema = closed({
  name: Type.String(),
  command: Type.Array(Type.String()),
  cwd: Type.Optional(Type.String()),
});

export type Runner = Static<typeof RunnerSchema>;

export function validateRunner({ name, command }: Runner, others: Runner[]): string | undefined {
  const isTaken = (named: string) => others.some((other) => other.name === named);
  const invalidName = RUNNER_NAMES.validate(name, isTaken);
  if (invalidName) return invalidName;
  return command[0]?.trim() ? undefined : "A runner needs a command";
}

export type Result = {
  status: "pass" | "fail" | "stopped";
  output: string;
  ms: number;
  code?: number;
  signal?: string;
};

export function buildRunner(name: string, typedCommand: string, folder: string): Runner | string {
  const command = splitTypedCommand(typedCommand);
  if (!command) return "The command has a quote that is never closed";
  const cwd = folder.trim();
  return { name: name.trim(), command, ...(cwd && { cwd }) };
}

export async function runCommandOf(
  exec: Exec,
  runner: Runner,
  signal?: AbortSignal,
  onOutput?: (soFar: string) => void,
): Promise<Result> {
  const [command, ...args] = runner.command;
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const result = await exec(command, args, { cwd: runner.cwd, signal, onOutput });
    const output = newest(result.stdout + result.stderr);
    const { code, signal: endedBy } = result;
    return { status: code === 0 ? "pass" : "fail", output, ms: ms(), code, signal: endedBy };
  } catch (error) {
    return { status: "fail", output: (error as Error).message, ms: ms() };
  }
}
