import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { Exec } from "./command.ts";
import { type JsonFile, parseJson, problemsIn } from "./schema.ts";

const MAX_OUTPUT = 64 * 1024;

const RunnerSchema = Type.Object({
  name: Type.String({ minLength: 1 }),
  command: Type.Array(Type.String(), { minItems: 1 }),
  cwd: Type.Optional(Type.String()),
});

const RunnersFileSchema = Type.Object({ runners: Type.Array(RunnerSchema) });

export type Runner = Static<typeof RunnerSchema>;

export type Result = { status: "pass" | "fail"; output: string; ms: number };

export function readRunners({ path, text }: JsonFile): { runners?: Runner[]; problems: string[] } {
  if (text === undefined) return { problems: [] };
  const parsed = parseJson(text);
  if (Value.Check(RunnersFileSchema, parsed)) return { runners: parsed.runners, problems: [] };
  return { runners: [], problems: problemsIn(RunnersFileSchema, parsed).map((problem) => `${path}: ${problem}`) };
}

export async function runRunner(exec: Exec, runner: Runner, signal?: AbortSignal): Promise<Result> {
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
