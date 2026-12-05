import type { KeyId } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import defaults from "./defaults.json" with { type: "json" };
import { type JsonFile, parseJson, problemsIn } from "./json.ts";
import { LazygitSchema } from "./lazygit.ts";
import { PrSourceSchema } from "./prs.ts";
import { ProviderSchema } from "./runs.ts";

const Key = Type.Unsafe<KeyId>(Type.String());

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
  keys: Type.Object({ toggle: Key, focus: Key, narrower: Key, wider: Key, lazygit: Key }),
});

export type Config = Static<typeof ConfigSchema>;

export function resolveConfig(layers: JsonFile[]): { config: Config; problems: string[] } {
  const problems: string[] = [];
  let config = Value.Parse(ConfigSchema, defaults);
  for (const { path, text } of layers) {
    if (text === undefined) continue;
    const checked = check(merge(config, parseJson(text)));
    if (Array.isArray(checked)) problems.push(...checked.map((problem) => `${path}: ${problem}`));
    else config = checked;
  }
  return { config, problems };
}

function check(candidate: unknown): Config | string[] {
  if (!Value.Check(ConfigSchema, candidate)) return problemsIn(ConfigSchema, candidate);
  const dangling = danglingNames(candidate);
  return dangling.length ? dangling : candidate;
}

export function scopesInOrder({ scope, scopes }: Config["prs"]): string[] {
  return [scope, ...Object.keys(scopes).filter((other) => other !== scope)];
}

function danglingNames({ prs, runs, providers }: Config): string[] {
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
