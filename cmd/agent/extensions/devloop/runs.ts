import { type Static, Type } from "typebox";
import { type Exec, newest, type Row, readField, readRequiredField, runFilled, runList } from "./command.ts";
import { parseJson } from "./json-file.ts";
import type { Listing } from "./row-list.ts";
import { closed } from "./schema.ts";

const StatusSchema = Type.Union([
  Type.Literal("running"),
  Type.Literal("pass"),
  Type.Literal("fail"),
  Type.Literal("skipped"),
  Type.Literal("unknown"),
]);

export const ProviderSchema = closed({
  list: Type.Array(Type.String(), { minItems: 1 }),
  logs: Type.Optional(Type.Array(Type.String(), { minItems: 1 })),
  view: Type.Optional(Type.Array(Type.String(), { minItems: 1 })),
  fields: closed({
    id: Type.String(),
    name: Type.String(),
    url: Type.Optional(Type.String()),
    title: Type.Optional(Type.String()),
    age: Type.Optional(Type.String()),
    status: Type.Array(Type.String(), { minItems: 1 }),
  }),
  status: Type.Record(Type.String(), StatusSchema),
});

export type Status = Static<typeof StatusSchema>;

export type Provider = Static<typeof ProviderSchema>;

export type Run = { id: string; name: string; url: string; status: Status; title?: string; started?: number };

export const isRunning = (run: Run) => run.status === "running";

const WORST_IS_LOWEST: Record<Status, number> = { fail: 0, running: 1, unknown: 2, pass: 3, skipped: 4 };

export function worstStatusNow(newestFirst: Run[]): Status | undefined {
  const newestOfEach = newestFirst.filter(
    (run, at) => newestFirst.findIndex((other) => other.name === run.name) === at,
  );
  const statuses = newestOfEach.map((run) => run.status);
  return statuses.toSorted((one, other) => WORST_IS_LOWEST[one] - WORST_IS_LOWEST[other])[0];
}

export type RunsView = { branch: string } & Listing<Run>;

export async function listRuns(exec: Exec, provider: Provider, branch: string): Promise<Run[]> {
  return (await runList(exec, provider.list, { branch })).map((row) => toRun(row, provider));
}

export async function lookUpRun(exec: Exec, provider: Provider, id: string): Promise<Run> {
  const view = provider.view ?? [];
  const row = parseJson(await runFilled(exec, view, { id }));
  if (typeof row !== "object" || row === null || Array.isArray(row))
    throw new Error(`${view[0]} did not print a JSON object`);
  return toRun(row as Row, provider);
}

export async function runLogs(exec: Exec, logs: string[], id: string): Promise<string> {
  return newest(await runFilled(exec, logs, { id }));
}

function toRun(row: Row, { list, fields, status }: Provider): Run {
  const word = String(fields.status.map((field) => row[field]).find((value) => value) ?? "");
  const printed = { by: list[0], a: "a run" };
  return {
    id: readRequiredField(row, fields.id, printed),
    name: readRequiredField(row, fields.name, printed),
    url: fields.url ? readField(row, fields.url) : "",
    status: Object.hasOwn(status, word) ? status[word] : "unknown",
    title: fields.title ? readField(row, fields.title) : undefined,
    started: fields.age ? Date.parse(String(row[fields.age])) || undefined : undefined,
  };
}
