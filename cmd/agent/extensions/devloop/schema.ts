import { type TProperties, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";
import { formatChoices } from "./text.ts";

export const defineStrictObject = <Properties extends TProperties>(properties: Properties) =>
  Type.Object(properties, { additionalProperties: false });

type ForbiddableSchema = { forbiddenToProjects?: boolean; properties?: TProperties };

export const forbidToProjects = <Schema extends TSchema>(schema: Schema): Schema => ({
  ...schema,
  forbiddenToProjects: true,
});

export function findSettingsForbiddenToProjects(schema: TSchema, path: string[] = []): string[] {
  const { forbiddenToProjects, properties = {} } = schema as ForbiddableSchema;
  if (forbiddenToProjects) return [path.join(".")];
  return Object.entries(properties).flatMap(([name, inner]) =>
    findSettingsForbiddenToProjects(inner, [...path, name]),
  );
}

export type Validated<Loaded> = { loaded: Loaded } | { problems: string[] };

export type Validator<Loaded> = (value: unknown) => Validated<Loaded>;

export const appendFilePath = (path: string) => (problem: string) => `${problem} (${path})`;

const formatSettingName = (pointer: string) => pointer.slice(1).replaceAll("/", ".");

export function listSchemaProblems(schema: TSchema, parsed: unknown): string[] {
  const errors = [...Value.Errors(schema, parsed)];
  const listAllowedValues = (path: string) =>
    errors.flatMap(({ instancePath, params }) =>
      instancePath === path && "allowedValue" in params ? [params.allowedValue] : [],
    );
  return errors
    .filter(
      (error) => error.keyword !== "additionalProperties" && !error.schemaPath.includes("/anyOf/"),
    )
    .map((error) => {
      const name = formatSettingName(error.instancePath);
      if (error.schemaPath.endsWith("/additionalProperties"))
        return `${name} is not a setting devloop knows`;
      if (error.keyword === "anyOf")
        return `${name} must be ${formatChoices(listAllowedValues(error.instancePath))}`;
      return `${name} ${error.message}`.trim();
    });
}
