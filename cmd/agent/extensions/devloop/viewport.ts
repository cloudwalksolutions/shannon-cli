import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { innerWidth } from "./frame.ts";
import { appendReset } from "./text.ts";

export type ShownRow = { text: string; line: number };

export class Viewport {
  private lines: string[] = [];
  private wrappedWidth?: number;
  private rows: ShownRow[] = [];
  private top = 0;
  private isAtEnd = true;

  constructor(private readonly countRows: () => number) {}

  show(lines: string[]): void {
    this.lines = lines;
    this.wrappedWidth = undefined;
  }

  layout(width: number): { shown: ShownRow[]; first: number; total: number } {
    if (width !== this.wrappedWidth) this.wrap(width);
    if (this.isAtEnd) this.top = this.lastTop;
    return {
      shown: this.rows.slice(this.top, this.top + this.countRows()),
      first: this.top,
      total: this.rows.length,
    };
  }

  scroll(delta: number): void {
    this.top = Math.min(Math.max(this.top + delta, 0), this.lastTop);
    this.isAtEnd = this.top === this.lastTop;
  }

  scrollToLine(line: number): void {
    const firstRow = this.rows.findIndex((row) => row.line === line);
    const lastRow = this.rows.findLastIndex((row) => row.line === line);
    const bottom = this.top + this.countRows() - 1;
    if (firstRow >= 0 && firstRow < this.top) this.scroll(firstRow - this.top);
    else if (lastRow > bottom) this.scroll(lastRow - bottom);
  }

  findLastShownLine(): number | undefined {
    return this.rows[Math.min(this.top + this.countRows(), this.rows.length) - 1]?.line;
  }

  findLineAt(y: number): number {
    const shownRows = Math.min(this.countRows(), this.rows.length - this.top);
    const row = Math.min(Math.max(y, 1), shownRows) - 1;
    return this.rows[this.top + row].line;
  }

  private get lastTop(): number {
    return Math.max(this.rows.length - this.countRows(), 0);
  }

  private wrap(width: number): void {
    const inner = Math.max(innerWidth(width), 1);
    this.wrappedWidth = width;
    this.rows = this.lines.flatMap((text, line) =>
      (text ? wrapTextWithAnsi(text, inner).map(appendReset) : [""]).map((row) => ({
        text: row,
        line,
      })),
    );
  }
}
