import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";

type IconStatus = Parameters<typeof statusIcon>[1];

export type StatusRow = { status: IconStatus; name: string; detail: string };

export const formatSeconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

export function drawStatusRow(theme: Paint, { status, name, detail }: StatusRow, width: number, spin: number): string {
  return spread(`${statusIcon(theme, status, spin)} ${name}`, detail, width);
}
