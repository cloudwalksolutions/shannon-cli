import { type Static, Type } from "typebox";
import { type Exec, truncateOutput } from "./command.ts";
import { defineStrictObject } from "./schema.ts";
import { validateName } from "./text.ts";
import { splitTypedCommand } from "./typed-command.ts";

export const RunnerSchema = defineStrictObject({
  name: Type.String(),
  command: Type.Array(Type.String()),
  cwd: Type.Optional(Type.String()),
});

export type RunnerDefinition = Static<typeof RunnerSchema>;

export function validateRunner(
  { name, command }: RunnerDefinition,
  others: RunnerDefinition[],
): string | undefined {
  const isTaken = (named: string) => others.some((other) => other.name === named);
  const invalidName = validateName("runner", name, isTaken);
  if (invalidName) return invalidName;
  return command[0]?.trim() ? undefined : "A runner needs a command";
}

export type RunResult = {
  status: "pass" | "fail" | "stopped";
  output: string;
  ms: number;
  code?: number;
  signal?: string;
};

export function buildRunner(
  name: string,
  typedCommand: string,
  folder: string,
): RunnerDefinition | string {
  const command = splitTypedCommand(typedCommand);
  if (!command) return "The command has a quote that is never closed";
  const cwd = folder.trim();
  return { name: name.trim(), command, ...(cwd && { cwd }) };
}

export async function runDefinition(
  exec: Exec,
  definition: RunnerDefinition,
  signal?: AbortSignal,
  onOutput?: (output: string) => void,
): Promise<RunResult> {
  const [command, ...args] = definition.command;
  const startedAt = performance.now();
  const readElapsedMs = () => Math.round(performance.now() - startedAt);
  try {
    const result = await exec(command, args, { cwd: definition.cwd, signal, onOutput });
    const output = truncateOutput(result.stdout + result.stderr);
    const { code, signal: exitSignal } = result;
    return {
      status: code === 0 ? "pass" : "fail",
      output,
      ms: readElapsedMs(),
      code,
      signal: exitSignal,
    };
  } catch (error) {
    return { status: "fail", output: (error as Error).message, ms: readElapsedMs() };
  }
}
