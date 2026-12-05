import type { TSchema } from "typebox";
import { Value } from "typebox/value";

export type JsonFile = { path: string; text?: string };

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function problemsIn(schema: TSchema, parsed: unknown): string[] {
  if (parsed === undefined) return ["is not valid JSON"];
  return [...Value.Errors(schema, parsed)].map((error) => `${error.instancePath} ${error.message}`);
}
