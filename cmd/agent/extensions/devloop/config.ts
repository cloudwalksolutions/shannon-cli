import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import defaults from "./defaults.json" with { type: "json" };
import { parseJson } from "./command.ts";
import { LazygitSchema } from "./lazygit.ts";
import { PrSourceSchema } from "./prs.ts";
import { ProviderSchema } from "./runs.ts";

const ConfigSchema = Type.Object({
  openOnStart: Type.Boolean(),
  poll: Type.Object({ idleSeconds: Type.Number({ minimum: 1 }), watchSeconds: Type.Number({ minimum: 1 }) }),
  dock: Type.Object({ width: Type.TemplateLiteral("${number}%") }),
  prs: Type.Intersect([
    PrSourceSchema,
    Type.Object({
      scope: Type.String(),
      scopes: Type.Record(Type.String(), Type.Array(Type.String(), { minItems: 1 })),
    }),
  ]),
  runs: Type.Object({ provider: Type.String(), tellAgent: Type.Boolean() }),
  tests: Type.Object({ tellAgent: Type.Boolean() }),
  providers: Type.Record(Type.String(), ProviderSchema),
  lazygit: LazygitSchema,
  keys: Type.Object({
    toggle: Type.String(),
    focus: Type.String(),
    narrower: Type.String(),
    wider: Type.String(),
    lazygit: Type.String(),
  }),
});

export type Config = Static<typeof ConfigSchema>;

export type Layer = { path: string; text?: string };

export function resolveConfig(layers: Layer[]): { config: Config; problems: string[] } {
  const problems: string[] = [];
  let config = Value.Parse(ConfigSchema, defaults);
  for (const { path, text } of layers) {
    if (text === undefined) continue;
    const parsed = parseJson(text);
    if (parsed === undefined) {
      problems.push(`${path}: is not valid JSON`);
      continue;
    }
    const candidate = merge(config, parsed);
    const errors = validate(candidate);
    if (errors.length) {
      problems.push(...errors.map((error) => `${path}: ${error}`));
      continue;
    }
    config = candidate as Config;
  }
  return { config, problems };
}

function validate(candidate: unknown): string[] {
  const errors = [...Value.Errors(ConfigSchema, candidate)];
  if (errors.length) return errors.map((e) => `${e.instancePath} ${e.message}`);
  const { prs, runs, providers } = candidate as Config;
  if (!(runs.provider in providers)) return [`/runs/provider names no provider in providers: ${runs.provider}`];
  if (!(prs.scope in prs.scopes)) return [`/prs/scope names no scope in prs.scopes: ${prs.scope}`];
  return [];
}

function merge(base: unknown, layer: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(layer)) return layer;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(layer)) merged[key] = merge(base[key], value);
  return merged;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
