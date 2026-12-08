import { type Static, Type } from "typebox";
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
