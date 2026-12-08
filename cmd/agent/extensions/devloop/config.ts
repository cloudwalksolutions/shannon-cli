import type { KeyId } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import defaults from "./defaults.json" with { type: "json" };
import { isPlainObject } from "./json.ts";
import { isKey, respellNamedKey } from "./key.ts";
import { LazygitSchema } from "./lazygit.ts";
import { PrSourceSchema } from "./prs.ts";
import { ProviderSchema } from "./runs.ts";
import { closed, findSettingsForbiddenToProjects, forbidToProjects, inFile, problemsIn } from "./schema.ts";
import { nameFormat, parseSettings, type SettingsText } from "./settings-file.ts";
import { isPlainText } from "./text.ts";
import { DOCK_WIDTH, isDockWidth, parsePercent } from "./width.ts";

const Key = Type.Unsafe<KeyId>(Type.String());

export const SearchesSchema = Type.Array(Type.String(), { minItems: 1 });

const A_DAY = 24 * 60 * 60;

const Interval = Type.Number({ minimum: 1, maximum: A_DAY });

export const ModeSchema = Type.Union([Type.Literal("float"), Type.Literal("vertical"), Type.Literal("horizontal")]);

const ConfigSchema = closed({
  openOnStart: Type.Boolean(),
  poll: closed({ idleSeconds: Interval, watchSeconds: Interval }),
  dock: closed({
    width: Type.TemplateLiteral("${number}%"),
    mode: ModeSchema,
  }),
  prs: closed({
    ...PrSourceSchema.properties,
    scope: Type.String(),
    scopes: Type.Record(Type.String(), SearchesSchema),
  }),
  runs: closed({ provider: Type.String(), tellAgent: Type.Boolean() }),
  tests: closed({ tellAgent: Type.Boolean() }),
  programs: closed({ tellAgent: Type.Boolean() }),
  providers: forbidToProjects(Type.Record(Type.String(), ProviderSchema)),
  lazygit: LazygitSchema,
  keys: closed({ toggle: Key, focus: Key, narrower: Key, wider: Key, lazygit: Key, mode: Key }),
});

export type Config = Static<typeof ConfigSchema>;

export const SHIPPED_SCOPES: Config["prs"]["scopes"] = defaults.prs.scopes;

type Layer = SettingsText & { fromProject?: boolean };

export function resolveConfig(layers: Layer[]): { config: Config; problems: string[]; leftOut: string[] } {
  const problems: string[] = [];
  const leftOut: string[] = [];
  const { default: _addedBySomeLoaders, ...shipped }: Record<string, unknown> = defaults;
  let config = Value.Parse(ConfigSchema, shipped);
  for (const { path, text, unreadable, fromProject } of layers) {
    if (unreadable !== undefined) {
      problems.push(inFile(path)(`The file could not be read: ${unreadable}`));
      leftOut.push(path);
    }
    if (text === undefined) continue;
    const parsed = parseSettings(path, text);
    const refused = fromProject ? refuseForbiddenSettingsIn(parsed) : [];
    const unusable = parsed === undefined ? [`The file is not valid ${nameFormat(path)}`] : refused;
    const checked = unusable.length ? unusable : check(merge(config, parsed));
    if (Array.isArray(checked)) {
      problems.push(...checked.map(inFile(path)));
      leftOut.push(path);
    } else config = checked;
  }
  return { config, problems, leftOut };
}

function refuseForbiddenSettingsIn(layer: unknown): string[] {
  const at = (setting: string) =>
    setting.split(".").reduce<unknown>((value, key) => (isPlainObject(value) ? value[key] : undefined), layer);
  return findSettingsForbiddenToProjects(ConfigSchema)
    .filter((setting) => at(setting) !== undefined)
    .map((setting) => `${setting} can only be set in your own devloop.json, not a project's`);
}

function check(candidate: unknown): Config | string[] {
  if (!Value.Check(ConfigSchema, candidate)) return problemsIn(ConfigSchema, candidate);
  const unusable = unusableValues(candidate);
  return unusable.length ? unusable : candidate;
}

function unusableValues({ prs, runs, providers, dock, keys }: Config): string[] {
  const { min, max } = DOCK_WIDTH;
  return [
    Object.hasOwn(providers, runs.provider) ? [] : [`runs.provider names no provider in providers: ${runs.provider}`],
    Object.keys(prs.scopes).every(isPlainText) ? [] : ["prs.scopes has a name that is not plain text"],
    Object.hasOwn(prs.scopes, prs.scope) ? [] : [`prs.scope names no scope in prs.scopes: ${prs.scope}`],
    isDockWidth(parsePercent(dock.width)) ? [] : [`dock.width must be from ${min}% to ${max}%`],
    Object.entries(keys).flatMap(([action, key], at, all) => keyProblems(action, key, all.slice(0, at))),
  ].flat();
}

function keyProblems(action: string, key: string, earlier: [action: string, key: string][]): string[] {
  const respelt = respellNamedKey(key);
  if (respelt !== key) return [`keys.${action} is not a key: ${key}, write it ${respelt}`];
  if (!isKey(key)) return [`keys.${action} is not a key: ${key}`];
  const twin = earlier.find(([, taken]) => taken === key);
  return twin ? [`keys.${action} is also the key for ${twin[0]}: ${key}`] : [];
}

function merge(base: unknown, layer: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(layer)) return layer;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(layer)) merged[key] = merge(base[key], value);
  return merged;
}
