export class Highlight {
  private movingEnd: number;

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
    this.moveEndTo(Math.min(Math.max(this.movingEnd + delta, 0), lastLine));
  }

  moveEndTo(line: number): void {
    this.movingEnd = line;
  }

  describe(): string {
    const { first, last } = this;
    return first === last ? `line ${first + 1}` : `lines ${first + 1}–${last + 1}`;
  }
}
