import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseJson, saveJson } from "./schema.ts";
import type { ScopesByName } from "./scopes.ts";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSearches = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((search) => typeof search === "string");

export class ScopesFile {
  constructor(private readonly path: string) {}

  scopes(): ScopesByName {
    const { prs } = this.settings() ?? {};
    const scopes = isObject(prs) && isObject(prs.scopes) ? prs.scopes : {};
    return Object.fromEntries(
      Object.entries(scopes).filter((entry): entry is [string, string[]] => isSearches(entry[1])),
    );
  }

  set(name: string, searches: string[]): string | undefined {
    return this.keep({ ...this.scopes(), [name]: searches });
  }

  remove(name: string): string | undefined {
    const { [name]: _removed, ...rest } = this.scopes();
    return this.keep(rest);
  }

  private keep(scopes: ScopesByName): string | undefined {
    const settings = this.settings();
    if (!settings) return `${basename(this.path)} is not valid JSON; fix it first`;
    const prs = isObject(settings.prs) ? settings.prs : {};
    return saveJson(this.path, { ...settings, prs: { ...prs, scopes } });
  }

  private settings(): Record<string, unknown> | undefined {
    if (!existsSync(this.path)) return {};
    const parsed = parseJson(readFileSync(this.path, "utf8"));
    return isObject(parsed) ? parsed : undefined;
  }
}
