import type { KeyId } from "@earendil-works/pi-tui";
import type { FailureReports } from "./failure-reports.ts";

export const CONFIRM = "tui.select.confirm";

export type Look = { focused: boolean; spin: number; rows: number };

export type Key = { key: KeyId | typeof CONFIRM; hint: string; act(): void };

export const writeBadge = (position: string, tellAgent: Pick<FailureReports, "isOn">) =>
  [position, `tell agent ${tellAgent.isOn() ? "on" : "off"}`].filter(Boolean).join(" · ");

export type Panel = {
  title(): string;
  badge(): string;
  summary(): string | undefined;
  render(width: number, look: Look): string[];
  move(delta: number): boolean;
  chooseRow(row: number): boolean;
  doubleClicked(): void;
  toTop(): void;
  toBottom(): void;
  keys(): Key[];
  reload?(): void;
  busy(): boolean;
  stop(): void;
};
