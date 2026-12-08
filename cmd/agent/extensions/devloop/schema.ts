import { type TProperties, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";
import { listChoices } from "./text.ts";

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

export type Validated<Held> = { held: Held } | { problems: string[] };

export type Validate<Held> = (written: unknown) => Validated<Held>;

export const inFile = (path: string) => (problem: string) => `${problem} (${path})`;

const setting = (pointer: string) => pointer.slice(1).replaceAll("/", ".");

export function problemsIn(schema: TSchema, parsed: unknown): string[] {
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
      if (error.keyword === "anyOf") return `${name} must be ${listChoices(choicesAt(error.instancePath))}`;
      return `${name} ${error.message}`.trim();
    });
}
