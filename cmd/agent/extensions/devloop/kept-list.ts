type Named = { name: string };

export type Keeping<Item extends Named, Entry, Written> = {
  file: { load(): { held?: Written; problems: string[] }; save(written: Written): string | undefined };
  list(written: Written): Entry[];
  write(items: Item[]): Written;
  build(entry: Entry): Item;
  isAsWritten(item: Item, entry: Entry): boolean;
  findUp(item: Item): Named | undefined;
  validate(entry: Entry, others: Item[]): string | undefined;
  redraw(): void;
};

export class KeptList<Item extends Named, Entry, Written> {
  private items: Item[] | undefined;

  constructor(
    written: Written | undefined,
    private readonly keeping: Keeping<Item, Entry, Written>,
  ) {
    this.items = written && keeping.list(written).map((entry) => keeping.build(entry));
  }

  get all(): Item[] | undefined {
    return this.items;
  }

  reload(): string[] {
    const problems = this.reloadFromFile();
    this.keeping.redraw();
    return problems;
  }

  add(entry: Entry): string | undefined {
    this.reloadFromFile();
    const refusal = this.keeping.validate(entry, this.held);
    if (refusal) return refusal;
    return this.become([...this.held, this.keeping.build(entry)]);
  }

  change({ name }: Named, to: Entry): string | undefined {
    this.reloadFromFile();
    const item = this.find(name);
    if (!item) return `${name} is no longer in the file`;
    const others = this.held.filter((other) => other !== item);
    const refusal = this.refuseWhileUp(item) ?? this.keeping.validate(to, others);
    if (refusal) return refusal;
    return this.become(this.held.map((other) => (other === item ? this.keeping.build(to) : other)));
  }

  remove({ name }: Named): string | undefined {
    this.reloadFromFile();
    const item = this.find(name);
    const refusal = item && this.refuseWhileUp(item);
    if (refusal) return refusal;
    return this.become(this.held.filter((other) => other !== item));
  }

  private get held(): Item[] {
    return this.items ?? [];
  }

  private find(name: string): Item | undefined {
    return this.held.find((item) => item.name === name);
  }

  private refuseWhileUp(item: Item): string | undefined {
    const up = this.keeping.findUp(item);
    return up && `Stop ${up.name} first`;
  }

  private reloadFromFile(): string[] {
    const { file, list, build, isAsWritten, findUp } = this.keeping;
    const { held: written, problems } = file.load();
    if (!written || problems.length > 0) return problems;
    const held = this.held;
    const taken = list(written).map((entry) => held.find((item) => isAsWritten(item, entry)) ?? build(entry));
    this.items = [...taken, ...held.filter((item) => findUp(item) && !taken.includes(item))];
    return [];
  }

  private become(items: Item[]): string | undefined {
    const refused = this.keeping.file.save(this.keeping.write(items));
    if (refused) return refused;
    this.items = items;
    this.keeping.redraw();
    return undefined;
  }
}
