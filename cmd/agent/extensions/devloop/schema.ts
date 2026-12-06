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

export const inFile = (path: string) => (problem: string) => `${problem} (${path})`;

const setting = (pointer: string) => pointer.slice(1).replaceAll("/", ".");

export function problemsIn(schema: TSchema, parsed: unknown): string[] {
  if (parsed === undefined) return ["The file is not valid JSON"];
  return [...Value.Errors(schema, parsed)]
    .filter((error) => error.keyword !== "additionalProperties")
    .map((error) =>
      error.schemaPath.endsWith("/additionalProperties")
        ? `${setting(error.instancePath)} is not a setting devloop knows`
        : `${setting(error.instancePath)} ${error.message}`.trim(),
    );
}
