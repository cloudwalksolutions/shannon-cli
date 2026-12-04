import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import defaults from "./defaults.json" with { type: "json" };
import { parseJson, ProviderSchema } from "./runs.ts";

const ConfigSchema = Type.Object({
  openOnStart: Type.Boolean(),
  poll: Type.Object({ idleSeconds: Type.Number({ minimum: 1 }) }),
  dock: Type.Object({ width: Type.TemplateLiteral("${number}%") }),
  runs: Type.Object({ provider: Type.String() }),
  providers: Type.Record(Type.String(), ProviderSchema),
  keys: Type.Object({ toggle: Type.String(), focus: Type.String(), narrower: Type.String(), wider: Type.String() }),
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
  const { runs, providers } = candidate as Config;
  if (!(runs.provider in providers)) return [`/runs/provider names no provider in providers: ${runs.provider}`];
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
