import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export type Paint = Pick<Theme, "fg" | "bg">;

export const innerWidth = (width: number) => Math.max(width - 4, 0);

export function frame(theme: Paint, title: string, body: string[], width: number, focused = false): string[] {
  const border = (text: string) => theme.fg(focused ? "accent" : "border", text);
  const dashes = (count: number) => "─".repeat(Math.max(count, 0));
  const inner = innerWidth(width);
  const heading = truncateToWidth(title, Math.max(inner - 1, 0));
  return [
    `${border("╭─ ")}${theme.fg("accent", heading)} ${border(`${dashes(width - 5 - visibleWidth(heading))}╮`)}`,
    ...body.map((line) => `${border("│")} ${truncateToWidth(line, inner, "...", true)} ${border("│")}`),
    border(`╰${dashes(width - 2)}╯`),
  ];
}

export function note(theme: Paint, text: string, width: number): string {
  return truncateToWidth(theme.fg("muted", text), width);
}
