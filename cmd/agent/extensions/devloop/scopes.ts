import { validateName } from "./text.ts";

export type ScopesByName = Record<string, string[]>;

const hasScope = (scopes: ScopesByName, name: string) => Object.hasOwn(scopes, name);

export const parseSearches = (lines: string): string[] =>
  lines
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

type UserScopes = {
  readScopes(): ScopesByName;
  set(name: string, searches: string[]): string | undefined;
  remove(name: string): string | undefined;
};

type Sources = { defaults: ScopesByName; user: UserScopes; project: ScopesByName };

export class Scopes {
  constructor(
    private readonly defaultName: string,
    private readonly sources: Sources,
  ) {}

  listNames(): string[] {
    return [this.defaultName, ...Object.keys(this.all).filter((name) => name !== this.defaultName)];
  }

  findNext(name: string): string {
    const names = this.listNames();
    return names[(names.indexOf(name) + 1) % names.length];
  }

  resolveName(name: string | undefined): string {
    return name !== undefined && hasScope(this.all, name) ? name : this.defaultName;
  }

  listSearches(name: string): string[] {
    return hasScope(this.all, name) ? this.all[name] : [];
  }

  add(name: string, searches: string[]): string | undefined {
    return (
      validateName("scope", name, (taken) => hasScope(this.all, taken)) ??
      this.change(name, searches)
    );
  }

  change(name: string, searches: string[]): string | undefined {
    if (hasScope(this.sources.project, name))
      return `The project sets ${name}; change it in the project's devloop.json`;
    if (searches.length === 0) return "A scope needs at least one search";
    return this.sources.user.set(name, searches);
  }

  remove(name: string): string | undefined {
    if (!hasScope(this.sources.user.readScopes(), name))
      return `${name} came with Shannon or the project, so it stays`;
    if (name === this.defaultName && !hasScope(this.nonUserScopes, name))
      return `${name} is the scope shown first, so it stays`;
    return this.sources.user.remove(name);
  }

  private get nonUserScopes(): ScopesByName {
    return { ...this.sources.defaults, ...this.sources.project };
  }

  private get all(): ScopesByName {
    return { ...this.sources.defaults, ...this.sources.user.readScopes(), ...this.sources.project };
  }
}
