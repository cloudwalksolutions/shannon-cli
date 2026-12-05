import { type TProperties, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

export type JsonFile = { path: string; text?: string };

export const closed = <Properties extends TProperties>(properties: Properties) =>
  Type.Object(properties, { additionalProperties: false });

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function problemsIn(schema: TSchema, parsed: unknown): string[] {
  if (parsed === undefined) return ["is not valid JSON"];
  return [...Value.Errors(schema, parsed)]
    .filter((error) => error.keyword !== "additionalProperties")
    .map((error) =>
      error.schemaPath.endsWith("/additionalProperties")
        ? `${error.instancePath} is not a setting devloop knows`
        : `${error.instancePath} ${error.message}`,
    );
}
