import { justifyRow, type Paint } from "./frame.ts";
import { drawStatusIcon } from "./icons.ts";

type IconStatus = Parameters<typeof drawStatusIcon>[1];

export type StatusRow = { status: IconStatus; name: string; detail: string; isTelling?: boolean };

export const TELLING_MARK = "⇢";

export const formatSeconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

export const drawRowName = (theme: Paint, name: string, isTelling = false) =>
  isTelling ? theme.fg("accent", `${name} ${TELLING_MARK}`) : name;

export function drawStatusRow(
  theme: Paint,
  { status, name, detail, isTelling }: StatusRow,
  width: number,
  spin: number,
): string {
  return justifyRow(
    `${drawStatusIcon(theme, status, spin)} ${drawRowName(theme, name, isTelling)}`,
    detail,
    width,
  );
}
