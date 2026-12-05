import type { KeyId } from "@earendil-works/pi-tui";

export const CONFIRM = "tui.select.confirm";

export type Look = { focused: boolean; spin: number; rows: number };

export type Key = { key: KeyId | typeof CONFIRM; act(): void };

export type Section = {
  title(): string;
  render(width: number, look: Look): string[];
  move(delta: number): void;
  keys(): Key[];
  busy(): boolean;
  stop(): void;
};
