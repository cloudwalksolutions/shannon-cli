import { type Static, Type } from "typebox";

export const StatusSchema = Type.Union([
  Type.Literal("running"),
  Type.Literal("pass"),
  Type.Literal("fail"),
  Type.Literal("skipped"),
  Type.Literal("unknown"),
]);

export const ProviderSchema = Type.Object({
  list: Type.Array(Type.String(), { minItems: 1 }),
  fields: Type.Object({
    id: Type.String(),
    name: Type.String(),
    url: Type.String(),
    status: Type.Array(Type.String(), { minItems: 1 }),
  }),
  status: Type.Record(Type.String(), StatusSchema),
});

export type Status = Static<typeof StatusSchema>;

export type Provider = Static<typeof ProviderSchema>;

export type Run = { id: string; name: string; url: string; status: Status };

export type Exec = (
  command: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string; code: number }>;

export async function listRuns(exec: Exec, provider: Provider, vars: Record<string, string>): Promise<Run[]> {
  const [command, ...args] = provider.list.map((part) =>
    part.replace(/\{(\w+)\}/g, (placeholder, name: string) => vars[name] ?? placeholder),
  );
  const result = await exec(command, args);
  if (result.code !== 0) throw new Error(result.stderr.trim());
  const rows = parseJson(result.stdout);
  if (!Array.isArray(rows)) throw new Error(`${command} did not print a JSON list`);
  return rows.map((row) => toRun(row as Record<string, unknown>, provider));
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toRun(row: Record<string, unknown>, { fields, status }: Provider): Run {
  const raw = fields.status.map((field) => row[field]).find((value) => value);
  return {
    id: String(row[fields.id]),
    name: String(row[fields.name]),
    url: String(row[fields.url]),
    status: status[String(raw)] ?? "unknown",
  };
}
