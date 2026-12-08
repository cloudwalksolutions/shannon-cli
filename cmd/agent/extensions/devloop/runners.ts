import { type Static, Type } from "typebox";
import { type Exec, newest } from "./command.ts";
import { isPlainText } from "./text.ts";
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

export type Result = {
  status: "pass" | "fail" | "stopped";
  output: string;
  ms: number;
  code?: number;
  signal?: string;
};

const NEEDS_NO_QUOTES = /^[\w@%+=:,./-]+$/;

const quoteIfNeeded = (part: string) => (NEEDS_NO_QUOTES.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`);

export const commandAsTyped = (runner: Runner) => runner.command.map(quoteIfNeeded).join(" ");

const QUOTES = ["'", '"'];

const ESCAPED_INSIDE_DOUBLE_QUOTES = ['"', "\\"];

function escapesTheNext(quote: string | undefined, next: string | undefined): boolean {
  if (next === undefined) return false;
  return quote === undefined || (quote === '"' && ESCAPED_INSIDE_DOUBLE_QUOTES.includes(next));
}

export function splitTypedCommand(typed: string): string[] | undefined {
  const parts: string[] = [];
  let part: string | undefined;
  let quote: string | undefined;
  const add = (text: string) => {
    part = (part ?? "") + text;
  };
  const endThePart = () => {
    if (part !== undefined) parts.push(part);
    part = undefined;
  };
  for (let at = 0; at < typed.length; at++) {
    const char = typed[at];
    if (char === "\\" && escapesTheNext(quote, typed[at + 1])) add(typed[++at]);
    else if (char === quote) quote = undefined;
    else if (quote !== undefined) add(char);
    else if (QUOTES.includes(char)) {
      quote = char;
      add("");
    } else if (/\s/.test(char)) endThePart();
    else add(char);
  }
  endThePart();
  return quote === undefined ? parts : undefined;
}

export function runnerTyped(name: string, command: string[], folder: string): Runner {
  const cwd = folder.trim();
  return { name: name.trim(), command, ...(cwd && { cwd }) };
}

export async function runCommandOf(exec: Exec, runner: Runner, signal?: AbortSignal): Promise<Result> {
  const [command, ...args] = runner.command;
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const result = await exec(command, args, { cwd: runner.cwd, signal });
    const output = newest(result.stdout + result.stderr);
    const { code, signal: endedBy } = result;
    return { status: code === 0 ? "pass" : "fail", output, ms: ms(), code, signal: endedBy };
  } catch (error) {
    return { status: "fail", output: (error as Error).message, ms: ms() };
  }
}
