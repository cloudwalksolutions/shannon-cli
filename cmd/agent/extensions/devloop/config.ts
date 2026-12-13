import type { KeyId } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import defaults from "./defaults.json" with { type: "json" };
import { GitAppSchema } from "./git-app.ts";
import { isPlainObject } from "./json.ts";
import { isValidKey, normalizeKeyName } from "./key.ts";
import { PrSourceSchema } from "./prs.ts";
import { ProviderSchema } from "./runs.ts";
import {
  appendFilePath,
  defineStrictObject,
  findSettingsForbiddenToProjects,
  forbidToProjects,
  listSchemaProblems,
} from "./schema.ts";
import { detectFormat, parseSettings, type SettingsText } from "./settings-file.ts";
import { isPlainText } from "./text.ts";
import { DOCK_WIDTH, isDockWidth, parsePercent } from "./width.ts";

const KeySchema = Type.Unsafe<KeyId>(Type.String());

export const SearchesSchema = Type.Array(Type.String(), { minItems: 1 });

const SECONDS_PER_DAY = 24 * 60 * 60;

const IntervalSchema = Type.Number({ minimum: 1, maximum: SECONDS_PER_DAY });

export const ModeSchema = Type.Union([
  Type.Literal("float"),
  Type.Literal("vertical"),
  Type.Literal("horizontal"),
]);

const ConfigSchema = defineStrictObject({
  openOnStart: Type.Boolean(),
  poll: defineStrictObject({ idleSeconds: IntervalSchema, watchSeconds: IntervalSchema }),
  dock: defineStrictObject({
    width: Type.TemplateLiteral("${number}%"),
    mode: ModeSchema,
  }),
  prs: defineStrictObject({
    ...PrSourceSchema.properties,
    scope: Type.String(),
    scopes: Type.Record(Type.String(), SearchesSchema),
  }),
  runs: defineStrictObject({ provider: Type.String(), autoTell: Type.Boolean() }),
  tests: defineStrictObject({ autoTell: Type.Boolean() }),
  programs: defineStrictObject({ autoTell: Type.Boolean() }),
  providers: forbidToProjects(Type.Record(Type.String(), ProviderSchema)),
  gitApp: GitAppSchema,
  keys: defineStrictObject({
    toggle: KeySchema,
    focus: KeySchema,
    narrower: KeySchema,
    wider: KeySchema,
    gitApp: KeySchema,
    mode: KeySchema,
    hide: KeySchema,
    showAll: KeySchema,
  }),
});

export type Config = Static<typeof ConfigSchema>;

export const DEFAULT_SCOPES: Config["prs"]["scopes"] = defaults.prs.scopes;

type Layer = SettingsText & { isProject?: boolean };

export function resolveConfig(
  layers: Layer[],
  renamed: Record<string, string> = RENAMED_SETTINGS,
): { config: Config; problems: string[]; skippedPaths: string[] } {
  const problems: string[] = [];
  const skippedPaths: string[] = [];
  const { default: _moduleDefault, ...defaultValues }: Record<string, unknown> = defaults;
  let config = Value.Parse(ConfigSchema, defaultValues);
  for (const { path, text, readError, isProject } of layers) {
    if (readError !== undefined) {
      problems.push(appendFilePath(path)(`The file could not be read: ${readError}`));
      skippedPaths.push(path);
    }
    if (text === undefined) continue;
    const parsed = parseSettings(path, text);
    problems.push(...removeRenamedSettings(parsed, renamed).map(appendFilePath(path)));
    const forbidden = isProject ? describeForbiddenSettings(parsed) : [];
    const layerProblems =
      parsed === undefined ? [`The file is not valid ${detectFormat(path)}`] : forbidden;
    const validated = layerProblems.length
      ? layerProblems
      : validateConfig(mergeLayer(config, parsed));
    if (Array.isArray(validated)) {
      problems.push(...validated.map(appendFilePath(path)));
      skippedPaths.push(path);
    } else config = validated;
  }
  return { config, problems, skippedPaths };
}

const RENAMED_SETTINGS: Record<string, string> = {};

function readSetting(settings: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (value, key) => (isPlainObject(value) ? value[key] : undefined),
    settings,
  );
}

function removeRenamedSettings(settings: unknown, renames: Record<string, string>): string[] {
  const notices: string[] = [];
  for (const [old, current] of Object.entries(renames)) {
    const path = old.split(".");
    const parent = readSetting(settings, path.slice(0, -1));
    const name = path.at(-1) ?? old;
    if (!isPlainObject(parent) || !Object.hasOwn(parent, name)) continue;
    delete parent[name];
    notices.push(`${old} is now ${current}; it was ignored`);
  }
  return notices;
}

function describeForbiddenSettings(layer: unknown): string[] {
  return findSettingsForbiddenToProjects(ConfigSchema)
    .filter((setting) => readSetting(layer, setting.split(".")) !== undefined)
    .map((setting) => `${setting} can only be set in your own devloop.json, not a project's`);
}

function validateConfig(candidate: unknown): Config | string[] {
  if (!Value.Check(ConfigSchema, candidate)) return listSchemaProblems(ConfigSchema, candidate);
  const problems = listInvalidValues(candidate);
  return problems.length ? problems : candidate;
}

function listInvalidValues({ prs, runs, providers, dock, keys }: Config): string[] {
  const { min, max } = DOCK_WIDTH;
  return [
    Object.hasOwn(providers, runs.provider)
      ? []
      : [`runs.provider names no provider in providers: ${runs.provider}`],
    Object.keys(prs.scopes).every(isPlainText)
      ? []
      : ["prs.scopes has a name that is not plain text"],
    Object.hasOwn(prs.scopes, prs.scope)
      ? []
      : [`prs.scope names no scope in prs.scopes: ${prs.scope}`],
    isDockWidth(parsePercent(dock.width)) ? [] : [`dock.width must be from ${min}% to ${max}%`],
    Object.entries(keys).flatMap(([action, key], index, all) =>
      listKeyProblems(action, key, all.slice(0, index)),
    ),
  ].flat();
}

function listKeyProblems(
  action: string,
  key: string,
  earlier: [action: string, key: string][],
): string[] {
  const normalized = normalizeKeyName(key);
  if (normalized !== key) return [`keys.${action} is not a key: ${key}, write it ${normalized}`];
  if (!isValidKey(key)) return [`keys.${action} is not a key: ${key}`];
  const duplicate = earlier.find(([, taken]) => taken === key);
  return duplicate ? [`keys.${action} is also the key for ${duplicate[0]}: ${key}`] : [];
}

function mergeLayer(base: unknown, layer: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(layer)) return layer;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(layer)) merged[key] = mergeLayer(base[key], value);
  return merged;
}
