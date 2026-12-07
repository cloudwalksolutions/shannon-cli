import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseJson, saveJson } from "./schema.ts";
import type { ScopesByName } from "./scopes.ts";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asWritten = (value: unknown): Record<string, unknown> => (isObject(value) ? value : {});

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
    return this.changePrs((prs) => ({ ...prs, scopes: { ...asWritten(prs.scopes), [name]: searches } }));
  }

  remove(name: string): string | undefined {
    return this.changePrs((prs) => {
      const { [name]: _removed, ...rest } = asWritten(prs.scopes);
      const { scope: shownFirst, ...withoutAFirstScope } = prs;
      return { ...(shownFirst === name ? withoutAFirstScope : prs), scopes: rest };
    });
  }

  private changePrs(change: (prs: Record<string, unknown>) => Record<string, unknown>): string | undefined {
    const settings = this.settings();
    if (!settings) return `${basename(this.path)} is not valid JSON; fix it first`;
    return saveJson(this.path, { ...settings, prs: change(asWritten(settings.prs)) });
  }

  private settings(): Record<string, unknown> | undefined {
    if (!existsSync(this.path)) return {};
    try {
      const parsed = parseJson(readFileSync(this.path, "utf8"));
      return isObject(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
}
