export class Selection<T> {
  private items: T[] = [];
  private index = 0;
  private top = 0;

  constructor(private readonly key: (item: T) => string) {}

  set(items: T[]): void {
    const chosen = this.chosen();
    this.items = items;
    const kept = chosen === undefined ? -1 : items.findIndex((item) => this.key(item) === this.key(chosen));
    if (kept >= 0) this.index = kept;
    else this.move(0);
  }

  move(delta: number): void {
    this.index = Math.min(Math.max(this.index + delta, 0), Math.max(this.items.length - 1, 0));
  }

  inView(rows: number): T[] {
    this.top = Math.min(Math.max(this.top, this.index - rows + 1), this.index);
    return this.items.slice(this.top, this.top + rows);
  }

  chosen(): T | undefined {
    return this.items[this.index];
  }
}
