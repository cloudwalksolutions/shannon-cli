export type Look = { focused: boolean; spin: number; rows: number };

export type Section = {
  title(): string;
  render(width: number, look: Look): string[];
  move(delta: number): void;
  confirm(): void;
  handleKey(data: string): boolean;
  stop(): void;
};
