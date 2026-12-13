import { basename } from "node:path";
import { Value } from "typebox/value";
import { SearchesSchema } from "./config.ts";
import { isPlainObject } from "./json.ts";
import type { ScopesByName } from "./scopes.ts";
import { SettingsFile } from "./settings-file.ts";

const toObjectOrEmpty = (value: unknown): Record<string, unknown> =>
  isPlainObject(value) ? value : {};

const isSearches = (value: unknown): value is string[] => Value.Check(SearchesSchema, value);

export class ScopesFile {
  private readonly file: SettingsFile;

  constructor(path: string) {
    this.file = new SettingsFile(path);
  }

  readScopes(): ScopesByName {
    const { prs } = this.loadSettings() ?? {};
    const scopes = isPlainObject(prs) && isPlainObject(prs.scopes) ? prs.scopes : {};
    return Object.fromEntries(
      Object.entries(scopes).filter((entry): entry is [string, string[]] => isSearches(entry[1])),
    );
  }

  set(name: string, searches: string[]): string | undefined {
    return this.changePrs((prs) => ({
      ...prs,
      scopes: { ...toObjectOrEmpty(prs.scopes), [name]: searches },
    }));
  }

  remove(name: string): string | undefined {
    return this.changePrs((prs) => {
      const { [name]: _removed, ...rest } = toObjectOrEmpty(prs.scopes);
      const { scope: defaultScope, ...prsWithoutDefaultScope } = prs;
      return { ...(defaultScope === name ? prsWithoutDefaultScope : prs), scopes: rest };
    });
  }

  private changePrs(
    change: (prs: Record<string, unknown>) => Record<string, unknown>,
  ): string | undefined {
    const settings = this.loadSettings();
    if (!settings)
      return `${basename(this.file.path)} is not valid ${this.file.format}; fix it first`;
    return this.file.write({ ...settings, prs: change(toObjectOrEmpty(settings.prs)) });
  }

  private loadSettings(): Record<string, unknown> | undefined {
    const { value, problem } = this.file.parse();
    if (value === undefined) return problem === undefined ? {} : undefined;
    return isPlainObject(value) ? value : undefined;
  }
}
