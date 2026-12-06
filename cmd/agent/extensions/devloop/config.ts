import type { KeyId } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import defaults from "./defaults.json" with { type: "json" };
import { LazygitSchema } from "./lazygit.ts";
import { PrSourceSchema } from "./prs.ts";
import { ProviderSchema } from "./runs.ts";
import { closed, inFile, type JsonFile, parseJson, problemsIn } from "./schema.ts";

export const DOCK_WIDTH = { min: 20, max: 80 };

export const hasModifier = (key: KeyId) => key.includes("+");

const CTRL_KEYS_ANY_TERMINAL_SENDS = /^([a-z]|space|[@[\\\]^_-])$/;

export function needsExtendedKeys(key: string): boolean {
  const modifiers = key.split("+").slice(0, -1);
  if (modifiers.includes("super")) return true;
  if (!modifiers.includes("ctrl")) return false;
  return modifiers.includes("shift") || !CTRL_KEYS_ANY_TERMINAL_SENDS.test(key.split("+").at(-1) ?? "");
}

const NAMED_KEYS =
  "escape|esc|enter|return|tab|space|backspace|delete|insert|clear|home|end|pageUp|pageDown|up|down|left|right|f1[0-2]?|f[2-9]";

const ONE_KEY = new RegExp(`\\+|^(${NAMED_KEYS})$`);

export const keysOf = (setting: KeyId): KeyId[] => (ONE_KEY.test(setting) ? [setting] : ([...setting] as KeyId[]));

const KEY_NAME = new RegExp(
  `^((ctrl|shift|alt|super)\\+)*(${NAMED_KEYS}|[a-z0-9\`\\-=[\\]\\\\;',./!@#$%^&*()_+|~{}:<>?])$`,
);

const Key = Type.Unsafe<KeyId>(Type.String());

export const ModeSchema = Type.Union([Type.Literal("float"), Type.Literal("vertical"), Type.Literal("horizontal")]);

const ConfigSchema = closed({
  openOnStart: Type.Boolean(),
  poll: closed({ idleSeconds: Type.Number({ minimum: 1 }), watchSeconds: Type.Number({ minimum: 1 }) }),
  dock: closed({
    width: Type.TemplateLiteral("${number}%"),
    mode: ModeSchema,
  }),
  prs: closed({
    ...PrSourceSchema.properties,
    scope: Type.String(),
    scopes: Type.Record(Type.String(), Type.Array(Type.String(), { minItems: 1 })),
  }),
  runs: closed({ provider: Type.String(), tellAgent: Type.Boolean() }),
  tests: closed({ tellAgent: Type.Boolean() }),
  providers: Type.Record(Type.String(), ProviderSchema),
  lazygit: LazygitSchema,
  keys: closed({ toggle: Key, focus: Key, narrower: Key, wider: Key, lazygit: Key, mode: Key }),
});

export type Config = Static<typeof ConfigSchema>;

type Layer = JsonFile & { fromProject?: boolean };

const COMMANDS = [["prs", "list"], ["prs", "open"], ["providers"], ["lazygit", "command"]];

export function resolveConfig(layers: Layer[]): { config: Config; problems: string[] } {
  const problems: string[] = [];
  const { default: _addedBySomeLoaders, ...shipped }: Record<string, unknown> = defaults;
  let config = Value.Parse(ConfigSchema, shipped);
  for (const { path, text, fromProject } of layers) {
    if (text === undefined) continue;
    const parsed = parseJson(text);
    const refused = fromProject ? commandsSetBy(parsed) : [];
    const checked = refused.length ? refused : check(merge(config, parsed));
    if (Array.isArray(checked)) problems.push(...checked.map(inFile(path)));
    else config = checked;
  }
  return { config, problems };
}

function commandsSetBy(layer: unknown): string[] {
  const at = (path: string[]) =>
    path.reduce<unknown>((value, key) => (isPlainObject(value) ? value[key] : undefined), layer);
  return COMMANDS.filter((path) => at(path) !== undefined).map(
    (path) => `${path.join(".")} can only be set in your own devloop.json, not a project's`,
  );
}

function check(candidate: unknown): Config | string[] {
  if (!Value.Check(ConfigSchema, candidate)) return problemsIn(ConfigSchema, candidate);
  const unusable = unusableValues(candidate);
  return unusable.length ? unusable : candidate;
}

export function scopesInOrder({ scope, scopes }: Config["prs"]): string[] {
  return [scope, ...Object.keys(scopes).filter((other) => other !== scope)];
}

function unusableValues({ prs, runs, providers, dock, keys }: Config): string[] {
  const width = Number.parseFloat(dock.width);
  const { min, max } = DOCK_WIDTH;
  return [
    Object.hasOwn(providers, runs.provider) ? [] : [`runs.provider names no provider in providers: ${runs.provider}`],
    Object.hasOwn(prs.scopes, prs.scope) ? [] : [`prs.scope names no scope in prs.scopes: ${prs.scope}`],
    width >= min && width <= max ? [] : [`dock.width must be from ${min}% to ${max}%`],
    Object.entries(keys).flatMap(([action, key], at, all) => keyProblems(action, key, all.slice(0, at))),
  ].flat();
}

function keyProblems(action: string, key: string, earlier: [action: string, key: string][]): string[] {
  const modifiers = key.split("+").slice(0, -1);
  const allKeys = keysOf(key as KeyId).every((typed) => KEY_NAME.test(typed));
  if (!allKeys || new Set(modifiers).size < modifiers.length) return [`keys.${action} is not a key: ${key}`];
  const twin = earlier.find(([, taken]) => taken === key);
  return twin ? [`keys.${action} is also the key for ${twin[0]}: ${key}`] : [];
}

function merge(base: unknown, layer: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(layer)) return layer;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(layer)) merged[key] = merge(base[key], value);
  return merged;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
