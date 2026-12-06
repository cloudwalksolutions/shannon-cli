import { type Static, Type } from "typebox";
import { type Exec, newest, type Row, runFilled, runList, visibleText } from "./command.ts";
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

const WORST_FIRST: Status[] = ["fail", "running", "unknown", "pass", "skipped"];

export function worstStatusNow(newestFirst: Run[]): Status | undefined {
  const newestOfEach = newestFirst.filter(
    (run, at) => newestFirst.findIndex((other) => other.name === run.name) === at,
  );
  return WORST_FIRST.find((status) => newestOfEach.some((run) => run.status === status));
}

export type RunsView = { branch: string } & Listing<Run>;

export async function listRuns(exec: Exec, provider: Provider, branch: string): Promise<Run[]> {
  return (await runList(exec, provider.list, { branch })).map((row) => toRun(row, provider));
}

export async function runLogs(exec: Exec, logs: string[], id: string): Promise<string> {
  return newest(await runFilled(exec, logs, { id }));
}

function toRun(row: Row, { fields, status }: Provider): Run {
  const raw = fields.status.map((field) => row[field]).find((value) => value);
  return {
    id: visibleText(row[fields.id]),
    name: visibleText(row[fields.name]),
    url: fields.url ? visibleText(row[fields.url]) : "",
    status: status[String(raw ?? "")] ?? "unknown",
    title: fields.title ? visibleText(row[fields.title] ?? "") : undefined,
    started: fields.age ? Date.parse(String(row[fields.age])) || undefined : undefined,
  };
}
