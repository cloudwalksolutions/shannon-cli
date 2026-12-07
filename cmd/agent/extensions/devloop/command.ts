import { replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";
import { parseJson } from "./schema.ts";

type Ended = { stdout: string; stderr: string; code: number; killed?: boolean; signal?: string };

export type Exec = (
  command: string,
  args: string[],
  options?: { cwd?: string; signal?: AbortSignal; timeout?: number },
) => Promise<Ended>;

export type Commands = (signal?: AbortSignal) => Exec;

export type Row = Record<string, unknown>;

const MAX_OUTPUT = 64 * 1024;

export const newest = (output: string) => output.slice(-MAX_OUTPUT);

export function visibleText(value: unknown): string {
  return replaceControlCharacters(stripTerminalSequences(String(value)));
}

export function readField(row: Row, field: string): string {
  return visibleText(row[field] ?? "");
}

export function readRequiredField(row: Row, field: string, printed: { by: string; a: string }): string {
  const value = readField(row, field);
  if (!value.trim()) throw new Error(`${printed.by} printed ${printed.a} with no ${field}`);
  return value;
}

export const isPlainText = (name: string) => name.trim() !== "" && visibleText(name) === name;

export async function runList(exec: Exec, argv: string[], vars: Record<string, string>): Promise<Row[]> {
  const rows = parseJson(await runFilled(exec, argv, vars));
  if (!Array.isArray(rows)) throw new Error(`${argv[0]} did not print a JSON list`);
  return rows;
}

export async function runFilled(exec: Exec, argv: string[], vars: Record<string, string>): Promise<string> {
  const [command, ...args] = fill(argv, vars);
  const result = await exec(command, args);
  if (result.code !== 0) throw new Error(whyItFailed(command, result));
  return result.stdout;
}

export function whyItFailed(command: string, { stderr, code, killed }: Ended): string {
  if (killed) return `${command} took too long and was stopped`;
  return visibleText(stderr).trim() || `${command} exited with ${code}`;
}

function fill(argv: string[], vars: Record<string, string>): string[] {
  return argv.map((part) => part.replace(/\{(\w+)\}/g, (placeholder, name: string) => vars[name] ?? placeholder));
}
