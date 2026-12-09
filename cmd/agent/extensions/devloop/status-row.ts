import { justifyRow, type Paint } from "./frame.ts";
import { drawStatusIcon } from "./icons.ts";

type IconStatus = Parameters<typeof drawStatusIcon>[1];

export type StatusRow = { status: IconStatus; name: string; detail: string };

export const formatSeconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

export function drawStatusRow(theme: Paint, { status, name, detail }: StatusRow, width: number, spin: number): string {
  return justifyRow(`${drawStatusIcon(theme, status, spin)} ${name}`, detail, width);
}
