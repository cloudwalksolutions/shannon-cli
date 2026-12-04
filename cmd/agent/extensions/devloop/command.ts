export type Exec = (
  command: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string; code: number }>;

export type Row = Record<string, unknown>;

export async function runList(exec: Exec, argv: string[], vars: Record<string, string>): Promise<Row[]> {
  const [command, ...args] = fill(argv, vars);
  const result = await exec(command, args);
  if (result.code !== 0) throw new Error(result.stderr.trim());
  const rows = parseJson(result.stdout);
  if (!Array.isArray(rows)) throw new Error(`${command} did not print a JSON list`);
  return rows;
}

export function fill(argv: string[], vars: Record<string, string>): string[] {
  return argv.map((part) => part.replace(/\{(\w+)\}/g, (placeholder, name: string) => vars[name] ?? placeholder));
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
