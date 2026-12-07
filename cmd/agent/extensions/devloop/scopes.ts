import { isPlainText } from "./command.ts";

export type ScopesByName = Record<string, string[]>;

const holds = (scopes: ScopesByName, name: string) => Object.hasOwn(scopes, name);

export const searchesTyped = (lines: string): string[] =>
  lines
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

type YourScopes = {
  scopes(): ScopesByName;
  set(name: string, searches: string[]): string | undefined;
  remove(name: string): string | undefined;
};

type Sources = { shipped: ScopesByName; yours: YourScopes; projects: ScopesByName };

export class Scopes {
  constructor(
    private readonly first: string,
    private readonly from: Sources,
  ) {}

  names(): string[] {
    return [this.first, ...Object.keys(this.all).filter((name) => name !== this.first)];
  }

  after(name: string): string {
    const names = this.names();
    return names[(names.indexOf(name) + 1) % names.length];
  }

  orFirst(name: string | undefined): string {
    return name !== undefined && holds(this.all, name) ? name : this.first;
  }

  searchesOf(name: string): string[] {
    return holds(this.all, name) ? this.all[name] : [];
  }

  add(name: string, searches: string[]): string | undefined {
    if (!name) return "A scope needs a name";
    if (!isPlainText(name)) return "A scope's name must be plain text on one line";
    if (holds(this.all, name)) return `There is already a scope called ${name}`;
    return this.change(name, searches);
  }

  change(name: string, searches: string[]): string | undefined {
    if (holds(this.from.projects, name)) return `The project sets ${name}; change it in the project's devloop.json`;
    if (searches.length === 0) return "A scope needs at least one search";
    return this.from.yours.set(name, searches);
  }

  remove(name: string): string | undefined {
    if (!holds(this.from.yours.scopes(), name)) return `${name} came with Shannon or the project, so it stays`;
    if (name === this.first && !holds(this.others, name)) return `${name} is the scope shown first, so it stays`;
    return this.from.yours.remove(name);
  }

  private get others(): ScopesByName {
    return { ...this.from.shipped, ...this.from.projects };
  }

  private get all(): ScopesByName {
    return { ...this.from.shipped, ...this.from.yours.scopes(), ...this.from.projects };
  }
}
