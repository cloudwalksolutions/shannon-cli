import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { drawNote, type Paint, truncate } from "./frame.ts";

export type Listing<T> = { source?: string; items?: T[]; error?: string };

type Messages = { loading: string; empty?: string };

type RowsLook = { focused: boolean; rows: number };

const ERROR_LINES = 3;

function shortenError(error: string, width: number): string[] {
  const lines = wrapTextWithAnsi(error, width);
  if (lines.length <= ERROR_LINES) return lines;
  return [...lines.slice(0, ERROR_LINES - 1), truncate(`${lines[ERROR_LINES - 1]}…`, width)];
}

export class RowList<T> {
  private listing: Listing<T> = {};
  private refreshError?: string;
  private note?: string;
  private index = 0;
  private top = 0;

  constructor(
    protected readonly theme: Paint,
    private readonly readKey: (item: T) => string,
  ) {}

  show(listing: Listing<T>): void {
    const isSameSource = listing.source === this.listing.source;
    this.refreshError = isSameSource && this.listing.items ? listing.error : undefined;
    if (this.refreshError) return;
    const chosen = this.chosen();
    this.listing = listing;
    const chosenIndex =
      chosen === undefined
        ? -1
        : this.items.findIndex((item) => this.readKey(item) === this.readKey(chosen));
    if (chosenIndex >= 0) this.index = chosenIndex;
    else this.moveBy(0);
  }

  setNote(note: string | undefined): void {
    this.note = note;
  }

  move(delta: number): boolean {
    this.note = undefined;
    return this.moveBy(delta);
  }

  private moveBy(delta: number): boolean {
    const from = this.index;
    this.index = Math.min(Math.max(from + delta, 0), Math.max(this.items.length - 1, 0));
    return this.index !== from;
  }

  chooseRow(row: number): boolean {
    const index = this.top + row;
    const exists = index < this.items.length;
    if (exists) this.index = index;
    return exists;
  }

  moveToTop(): void {
    this.index = 0;
  }

  moveToBottom(): void {
    this.index = Math.max(this.items.length - 1, 0);
  }

  chosen(): T | undefined {
    return this.items[this.index];
  }

  summarize(summarizeItems: (items: T[]) => string): string {
    const { items, error } = this.listing;
    if (error || this.refreshError) return "!";
    return items ? summarizeItems(items) : "…";
  }

  position(): string {
    return this.items.length ? `${this.index + 1}/${this.items.length}` : "";
  }

  renderRows(
    width: number,
    look: RowsLook,
    messages: Messages,
    draw: (item: T) => string,
    hint?: string,
  ): string[] {
    const note = this.note ?? this.refreshError ?? hint;
    if (!note) return this.drawRows(width, look, messages, draw);
    return [
      ...this.drawRows(width, { ...look, rows: look.rows - 1 }, messages, draw),
      drawNote(this.theme, note, width),
    ];
  }

  private drawRows(
    width: number,
    { focused, rows }: RowsLook,
    messages: Messages,
    draw: (item: T) => string,
  ): string[] {
    const { theme } = this;
    const { items, error } = this.listing;
    if (error) return shortenError(error, width).map((line) => theme.fg("error", line));
    if (!items) return [drawNote(theme, messages.loading, width)];
    if (items.length === 0) return messages.empty ? [drawNote(theme, messages.empty, width)] : [];
    return this.sliceVisible(rows).map((item) => {
      const line = truncate(draw(item), width);
      return focused && item === this.chosen() ? theme.bg("selectedBg", line) : line;
    });
  }

  private get items(): T[] {
    return this.listing.items ?? [];
  }

  private sliceVisible(rows: number): T[] {
    const lastTop = Math.max(this.items.length - rows, 0);
    this.top = Math.min(Math.max(this.top, this.index - rows + 1), this.index, lastTop);
    return this.items.slice(this.top, this.top + rows);
  }
}
