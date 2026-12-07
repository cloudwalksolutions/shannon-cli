import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { type TProperties, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

export type JsonFile = { path: string; text?: string; unreadable?: string };

export const closed = <Properties extends TProperties>(properties: Properties) =>
  Type.Object(properties, { additionalProperties: false });

type MaybeForbidden = { forbiddenToProjects?: boolean; properties?: TProperties };

export const forbidToProjects = <Schema extends TSchema>(schema: Schema): Schema => ({
  ...schema,
  forbiddenToProjects: true,
});

export function findSettingsForbiddenToProjects(schema: TSchema, at: string[] = []): string[] {
  const { forbiddenToProjects, properties = {} } = schema as MaybeForbidden;
  if (forbiddenToProjects) return [at.join(".")];
  return Object.entries(properties).flatMap(([name, inner]) => findSettingsForbiddenToProjects(inner, [...at, name]));
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function saveJson(path: string, value: unknown): string | undefined {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
    return undefined;
  } catch (error) {
    return `Couldn't save ${basename(path)}: ${(error as Error).message}`;
  }
}

export const inFile = (path: string) => (problem: string) => `${problem} (${path})`;

const setting = (pointer: string) => pointer.slice(1).replaceAll("/", ".");

const oneOf = (choices: unknown[]) => `${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}`;

export function problemsIn(schema: TSchema, parsed: unknown): string[] {
  if (parsed === undefined) return ["The file is not valid JSON"];
  const errors = [...Value.Errors(schema, parsed)];
  const choicesAt = (path: string) =>
    errors.flatMap(({ instancePath, params }) =>
      instancePath === path && "allowedValue" in params ? [params.allowedValue] : [],
    );
  return errors
    .filter((error) => error.keyword !== "additionalProperties" && !error.schemaPath.includes("/anyOf/"))
    .map((error) => {
      const name = setting(error.instancePath);
      if (error.schemaPath.endsWith("/additionalProperties")) return `${name} is not a setting devloop knows`;
      if (error.keyword === "anyOf") return `${name} must be ${oneOf(choicesAt(error.instancePath))}`;
      return `${name} ${error.message}`.trim();
    });
}
