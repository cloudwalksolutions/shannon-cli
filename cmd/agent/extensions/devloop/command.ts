import { parseJson } from "./json.ts";
import { sanitizeText } from "./text.ts";

type ExecResult = {
  stdout: string;
  stderr: string;
  code: number;
  killed?: boolean;
  signal?: string;
};

export type Exec = (
  command: string,
  args: string[],
  options?: {
    cwd?: string;
    env?: Record<string, string>;
    signal?: AbortSignal;
    timeout?: number;
    onOutput?(output: string): void;
  },
) => Promise<ExecResult>;

export type ExecFactory = (signal?: AbortSignal) => Exec;

export type Row = Record<string, unknown>;

const MAX_OUTPUT = 64 * 1024;

export const truncateOutput = (output: string) => output.slice(-MAX_OUTPUT);

export function readField(row: Row, field: string): string {
  return sanitizeText(row[field] ?? "");
}

export function readRequiredField(
  row: Row,
  field: string,
  source: { command: string; item: string },
): string {
  const value = readField(row, field);
  if (!value.trim()) throw new Error(`${source.command} printed ${source.item} with no ${field}`);
  return value;
}

export async function runJsonList(
  exec: Exec,
  argv: string[],
  vars: Record<string, string>,
): Promise<Row[]> {
  const rows = parseJson(await runWithVars(exec, argv, vars));
  if (!Array.isArray(rows)) throw new Error(`${argv[0]} did not print a JSON list`);
  return rows;
}

export async function runWithVars(
  exec: Exec,
  argv: string[],
  vars: Record<string, string>,
): Promise<string> {
  const [command, ...args] = fillPlaceholders(argv, vars);
  const result = await exec(command, args);
  if (result.code !== 0) throw new Error(describeFailure(command, result));
  return result.stdout;
}

export function describeFailure(command: string, { stderr, code, killed }: ExecResult): string {
  if (killed) return `${command} took too long and was stopped`;
  return sanitizeText(stderr).trim() || `${command} exited with ${code}`;
}

export function fillPlaceholders(argv: string[], vars: Record<string, string>): string[] {
  return argv.map((part) =>
    part.replace(/\{(\w+)\}/g, (placeholder, name: string) => vars[name] ?? placeholder),
  );
}
