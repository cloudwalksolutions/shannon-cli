export class Highlight {
  private movingEnd: number;
  private isDragged = false;

  constructor(private readonly anchor: number) {
    this.movingEnd = anchor;
  }

  get end(): number {
    return this.movingEnd;
  }

  get first(): number {
    return Math.min(this.anchor, this.movingEnd);
  }

  get last(): number {
    return Math.max(this.anchor, this.movingEnd);
  }

  includes(line: number): boolean {
    return line >= this.first && line <= this.last;
  }

  moveEnd(delta: number, lastLine: number): void {
    this.movingEnd = Math.min(Math.max(this.movingEnd + delta, 0), lastLine);
  }

  dragTo(line: number): void {
    this.movingEnd = line;
    this.isDragged = true;
  }

  get wasDragged(): boolean {
    return this.isDragged;
  }

  quote(lines: string[], title: string): string {
    const { first, last } = this;
    const where = first === last ? `line ${first + 1}` : `lines ${first + 1}–${last + 1}`;
    return `${title}, ${where}:\n${lines.slice(first, last + 1).join("\n")}`;
  }
}
