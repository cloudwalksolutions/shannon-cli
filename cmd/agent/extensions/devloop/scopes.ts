type Searches = Record<string, string[]>;

export class Scopes {
  constructor(
    private readonly first: string,
    private readonly fixed: Searches,
    private yours: Searches,
    private readonly keep: (yours: Searches) => void,
  ) {}

  names(): string[] {
    return [this.first, ...Object.keys(this.all).filter((name) => name !== this.first)];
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
    if (searches.length === 0) return "A scope needs at least one search";
    this.become({ ...this.yours, [name]: searches });
    return undefined;
  }

  remove(name: string): string | undefined {
    if (!(name in this.yours)) return `${name} came with Shannon or the project, so it stays`;
    if (name === this.first && !(name in this.fixed)) return `${name} is the scope shown first, so it stays`;
    const { [name]: _removed, ...rest } = this.yours;
    this.become(rest);
    return undefined;
  }

  private become(yours: Searches): void {
    this.yours = yours;
    this.keep(yours);
  }

  private get all(): Searches {
    return { ...this.fixed, ...this.yours };
  }
}
