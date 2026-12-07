export type Searches = Record<string, string[]>;

export const searchesTyped = (lines: string): string[] =>
  lines
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export class Scopes {
  constructor(
    private readonly first: string,
    private readonly shipped: Searches,
    private yours: Searches,
    private readonly keep: (yours: Searches) => string | undefined,
    private readonly projects: Searches = {},
  ) {}

  names(): string[] {
    return [this.first, ...Object.keys(this.all).filter((name) => name !== this.first)];
  }

  after(name: string): string {
    const names = this.names();
    return names[(names.indexOf(name) + 1) % names.length];
  }

  orFirst(name: string | undefined): string {
    return name !== undefined && name in this.all ? name : this.first;
  }

  searchesOf(name: string): string[] {
    return this.all[name] ?? [];
  }

  add(name: string, searches: string[]): string | undefined {
    if (!name) return "A scope needs a name";
    if (name in this.all) return `There is already a scope called ${name}`;
    return this.change(name, searches);
  }

  change(name: string, searches: string[]): string | undefined {
    if (name in this.projects) return `The project sets ${name}; change it in the project's devloop.json`;
    if (searches.length === 0) return "A scope needs at least one search";
    return this.become({ ...this.yours, [name]: searches });
  }

  remove(name: string): string | undefined {
    if (!(name in this.yours)) return `${name} came with Shannon or the project, so it stays`;
    if (name === this.first && !(name in this.others)) return `${name} is the scope shown first, so it stays`;
    const { [name]: _removed, ...rest } = this.yours;
    return this.become(rest);
  }

  private become(yours: Searches): string | undefined {
    const refused = this.keep(yours);
    if (!refused) this.yours = yours;
    return refused;
  }

  private get others(): Searches {
    return { ...this.shipped, ...this.projects };
  }

  private get all(): Searches {
    return { ...this.shipped, ...this.yours, ...this.projects };
  }
}
