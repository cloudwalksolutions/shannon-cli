import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { parseJson } from "./schema.ts";
import type { Searches } from "./scopes.ts";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSearches = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((search) => typeof search === "string");

export class ScopesFile {
  constructor(private readonly path: string) {}

  scopes(): Searches {
    const { prs } = this.settings() ?? {};
    const scopes = isObject(prs) && isObject(prs.scopes) ? prs.scopes : {};
    return Object.fromEntries(
      Object.entries(scopes).filter((entry): entry is [string, string[]] => isSearches(entry[1])),
    );
  }

  keep(scopes: Searches): string | undefined {
    const settings = this.settings();
    if (!settings) return `${basename(this.path)} is not valid JSON; fix it first`;
    const prs = isObject(settings.prs) ? settings.prs : {};
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify({ ...settings, prs: { ...prs, scopes } }, null, 2)}\n`);
    return undefined;
  }

  private settings(): Record<string, unknown> | undefined {
    if (!existsSync(this.path)) return {};
    const parsed = parseJson(readFileSync(this.path, "utf8"));
    return isObject(parsed) ? parsed : undefined;
  }
}
