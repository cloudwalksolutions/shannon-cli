import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { ModeSchema } from "./config.ts";
import { parseJson } from "./schema.ts";

const StateSchema = Type.Object({
  width: Type.Optional(Type.Number()),
  mode: Type.Optional(ModeSchema),
  tellAgent: Type.Optional(Type.Object({ tests: Type.Optional(Type.Boolean()), runs: Type.Optional(Type.Boolean()) })),
});

export type State = Static<typeof StateSchema>;

export function loadState(path: string): State {
  const saved = existsSync(path) ? parseJson(readFileSync(path, "utf8")) : undefined;
  return Value.Check(StateSchema, saved) ? saved : {};
}

export function saveState(path: string, change: State): void {
  const saved = loadState(path);
  const tellAgent = change.tellAgent && { ...saved.tellAgent, ...change.tellAgent };
  writeFileSync(path, `${JSON.stringify({ ...saved, ...change, ...(tellAgent && { tellAgent }) })}\n`);
}
