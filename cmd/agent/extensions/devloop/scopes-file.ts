import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type JsonFile, parseJson } from "./schema.ts";
import type { Searches } from "./scopes.ts";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSearches = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((search) => typeof search === "string");

function settingsIn({ text }: JsonFile): Record<string, unknown> {
  const parsed = text === undefined ? undefined : parseJson(text);
  return isObject(parsed) ? parsed : {};
}

export function scopesIn(file: JsonFile): Searches {
  const { prs } = settingsIn(file);
  const scopes = isObject(prs) && isObject(prs.scopes) ? prs.scopes : {};
  return Object.fromEntries(
    Object.entries(scopes).filter((entry): entry is [string, string[]] => isSearches(entry[1])),
  );
}

export function keepScopes(file: JsonFile, scopes: Searches): void {
  const settings = settingsIn(file);
  const prs = isObject(settings.prs) ? settings.prs : {};
  mkdirSync(dirname(file.path), { recursive: true });
  writeFileSync(file.path, `${JSON.stringify({ ...settings, prs: { ...prs, scopes } }, null, 2)}\n`);
}
