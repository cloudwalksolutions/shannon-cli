import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parseJson } from "./command.ts";

const StateSchema = Type.Object({ width: Type.Optional(Type.Number()) });

export type State = Static<typeof StateSchema>;

export function loadState(path: string): State {
  const saved = existsSync(path) ? parseJson(readFileSync(path, "utf8")) : undefined;
  return Value.Check(StateSchema, saved) ? saved : {};
}

export function saveState(path: string, state: State): void {
  writeFileSync(path, `${JSON.stringify(state)}\n`);
}
