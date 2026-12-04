import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Paint } from "./panel.ts";

export function frame(theme: Paint, title: string, body: string[], width: number): string[] {
  const border = (text: string) => theme.fg("border", text);
  const inner = width - 4;
  const heading = truncateToWidth(title, inner - 1);
  const fill = "─".repeat(width - 5 - visibleWidth(heading));
  return [
    `${border("╭─ ")}${theme.fg("accent", heading)} ${border(`${fill}╮`)}`,
    ...body.map((line) => `${border("│")} ${truncateToWidth(line, inner, "...", true)} ${border("│")}`),
    border(`╰${"─".repeat(width - 2)}╯`),
  ];
}
