import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export type Paint = Pick<Theme, "fg" | "bg">;

export function frame(theme: Paint, title: string, body: string[], width: number, focused = false): string[] {
  const border = (text: string) => theme.fg(focused ? "accent" : "border", text);
  const inner = width - 4;
  const heading = truncateToWidth(title, inner - 1);
  const fill = "─".repeat(width - 5 - visibleWidth(heading));
  return [
    `${border("╭─ ")}${theme.fg("accent", heading)} ${border(`${fill}╮`)}`,
    ...body.map((line) => `${border("│")} ${truncateToWidth(line, inner, "...", true)} ${border("│")}`),
    border(`╰${"─".repeat(width - 2)}╯`),
  ];
}

export function note(theme: Paint, text: string, width: number): string {
  return truncateToWidth(theme.fg("muted", text), width);
}
