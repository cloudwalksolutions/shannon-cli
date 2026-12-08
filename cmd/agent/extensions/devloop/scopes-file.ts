import { basename } from "node:path";
import { isPlainObject, JsonFile, parseJson } from "./json-file.ts";
import type { ScopesByName } from "./scopes.ts";

const asWritten = (value: unknown): Record<string, unknown> => (isPlainObject(value) ? value : {});

const isSearches = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((search) => typeof search === "string");

export class ScopesFile {
  private readonly file: JsonFile;

  constructor(path: string) {
    this.file = new JsonFile(path);
  }

  scopes(): ScopesByName {
    const { prs } = this.settings() ?? {};
    const scopes = isPlainObject(prs) && isPlainObject(prs.scopes) ? prs.scopes : {};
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
    if (!settings) return `${basename(this.file.path)} is not valid JSON; fix it first`;
    return this.file.write({ ...settings, prs: change(asWritten(settings.prs)) });
  }

  private settings(): Record<string, unknown> | undefined {
    const { text, unreadable } = this.file.read();
    if (text === undefined) return unreadable === undefined ? {} : undefined;
    const parsed = parseJson(text);
    return isPlainObject(parsed) ? parsed : undefined;
  }
}
