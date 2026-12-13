export const DOCK_WIDTH = { min: 20, max: 80 };

const WIDTH_STEP = 5;

export const parsePercent = (setting: string) => Number.parseFloat(setting);

export const isDockWidth = (percent: number) =>
  percent >= DOCK_WIDTH.min && percent <= DOCK_WIDTH.max;

export const clampWidth = (percent: number) =>
  Math.min(Math.max(Math.round(percent), DOCK_WIDTH.min), DOCK_WIDTH.max);

export const widen = (percent: number) => clampWidth(percent + WIDTH_STEP);

export const narrow = (percent: number) => clampWidth(percent - WIDTH_STEP);

export function toWidthPercent(borderColumn: number, terminalColumns: number): number {
  return ((terminalColumns - borderColumn) / terminalColumns) * 100;
}
