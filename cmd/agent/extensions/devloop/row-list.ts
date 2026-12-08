import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { cut, drawNote, type Paint } from "./frame.ts";

export type Listing<T> = { of?: string; items?: T[]; error?: string };

type Words = { loading: string; empty?: string };

type RowsLook = { focused: boolean; rows: number };

const ERROR_LINES = 3;

function shortenError(error: string, width: number): string[] {
  const lines = wrapTextWithAnsi(error, width);
  if (lines.length <= ERROR_LINES) return lines;
  return [...lines.slice(0, ERROR_LINES - 1), cut(`${lines[ERROR_LINES - 1]}…`, width)];
}

export class RowList<T> {
  private listed: Listing<T> = {};
  private failed?: string;
  private said?: string;
  private index = 0;
  private top = 0;

  constructor(
    protected readonly theme: Paint,
    private readonly key: (item: T) => string,
  ) {}

  show(listed: Listing<T>): void {
    const ofTheSame = listed.of === this.listed.of;
    this.failed = ofTheSame && this.listed.items ? listed.error : undefined;
    if (this.failed) return;
    const chosen = this.chosen();
    this.listed = listed;
    const kept = chosen === undefined ? -1 : this.items.findIndex((item) => this.key(item) === this.key(chosen));
    if (kept >= 0) this.index = kept;
    else this.step(0);
  }

  say(note: string | undefined): void {
    this.said = note;
  }

  move(delta: number): boolean {
    this.said = undefined;
    return this.step(delta);
  }

  private step(delta: number): boolean {
    const from = this.index;
    this.index = Math.min(Math.max(from + delta, 0), Math.max(this.items.length - 1, 0));
    return this.index !== from;
  }

  chooseRow(row: number): boolean {
    const at = this.top + row;
    const there = at < this.items.length;
    if (there) this.index = at;
    return there;
  }

  toTop(): void {
    this.index = 0;
  }

  toBottom(): void {
    this.index = Math.max(this.items.length - 1, 0);
  }

  chosen(): T | undefined {
    return this.items[this.index];
  }

  summaryOf(ofItems: (items: T[]) => string): string {
    const { items, error } = this.listed;
    if (error || this.failed) return "!";
    return items ? ofItems(items) : "…";
  }

  position(): string {
    return this.items.length ? `${this.index + 1}/${this.items.length}` : "";
  }

  renderEach(width: number, look: RowsLook, words: Words, draw: (item: T) => string, hint?: string): string[] {
    const said = this.said ?? this.failed ?? hint;
    if (!said) return this.drawRows(width, look, words, draw);
    return [...this.drawRows(width, { ...look, rows: look.rows - 1 }, words, draw), drawNote(this.theme, said, width)];
  }

  private drawRows(width: number, { focused, rows }: RowsLook, words: Words, draw: (item: T) => string): string[] {
    const { theme } = this;
    const { items, error } = this.listed;
    if (error) return shortenError(error, width).map((line) => theme.fg("error", line));
    if (!items) return [drawNote(theme, words.loading, width)];
    if (items.length === 0) return words.empty ? [drawNote(theme, words.empty, width)] : [];
    return this.inView(rows).map((item) => {
      const line = cut(draw(item), width);
      return focused && item === this.chosen() ? theme.bg("selectedBg", line) : line;
    });
  }

  private get items(): T[] {
    return this.listed.items ?? [];
  }

  private inView(rows: number): T[] {
    const lastTop = Math.max(this.items.length - rows, 0);
    this.top = Math.min(Math.max(this.top, this.index - rows + 1), this.index, lastTop);
    return this.items.slice(this.top, this.top + rows);
  }
}
