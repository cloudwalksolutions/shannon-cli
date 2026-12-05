import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parseJson } from "./command.ts";
import type { Layer } from "./config.ts";

const MAX_OUTPUT = 64 * 1024;

export const RunnerSchema = Type.Object({
  name: Type.String({ minLength: 1 }),
  command: Type.Array(Type.String(), { minItems: 1 }),
  cwd: Type.Optional(Type.String()),
});

const RunnersFileSchema = Type.Object({ runners: Type.Array(RunnerSchema) });

export type Runner = Static<typeof RunnerSchema>;

export type RunExec = (
  command: string,
  args: string[],
  options: { cwd?: string; signal?: AbortSignal },
) => Promise<{ stdout: string; stderr: string; code: number }>;

export type Result = { status: "pass" | "fail"; output: string; ms: number };

export function readRunners({ path, text }: Layer): { runners?: Runner[]; problems: string[] } {
  if (text === undefined) return { problems: [] };
  const parsed = parseJson(text);
  if (parsed === undefined) return { runners: [], problems: [`${path}: is not valid JSON`] };
  const errors = [...Value.Errors(RunnersFileSchema, parsed)];
  if (errors.length) return { runners: [], problems: errors.map((e) => `${path}: ${e.instancePath} ${e.message}`) };
  return { runners: (parsed as Static<typeof RunnersFileSchema>).runners, problems: [] };
}

export async function runRunner(exec: RunExec, runner: Runner, signal?: AbortSignal): Promise<Result> {
  const [command, ...args] = runner.command;
  const started = Date.now();
  try {
    const result = await exec(command, args, { cwd: runner.cwd, signal });
    const output = (result.stdout + result.stderr).slice(-MAX_OUTPUT);
    return { status: result.code === 0 ? "pass" : "fail", output, ms: Date.now() - started };
  } catch (error) {
    return { status: "fail", output: (error as Error).message, ms: Date.now() - started };
  }
}
