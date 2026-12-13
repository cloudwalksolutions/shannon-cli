import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export type Paint = Pick<Theme, "fg" | "bg">;

export type Edges = { title: string; badge?: string; footer?: string; focused?: boolean };

export const innerWidth = (width: number) => Math.max(width - 4, 0);

export const footerWidth = (width: number) => Math.max(innerWidth(width) - 1, 0);

export const truncate = (text: string, width: number, pad = false) =>
  truncateToWidth(text, width, "…", pad);

const MIN_BOX_WIDTH = "╭─  ╮".length;

const BADGE_BORDER_WIDTH = "╭─  ─  ─╮".length;

const repeatDash = (count: number) => "─".repeat(Math.max(count, 0));

export function drawFrame(theme: Paint, edges: Edges, body: string[], width: number): string[] {
  const { title, footer, focused = false } = edges;
  const paintBorder = (text: string) => theme.fg(focused ? "accent" : "border", text);
  const inner = innerWidth(width);
  const badge = truncate(edges.badge ?? "", Math.max(width - BADGE_BORDER_WIDTH, 0));
  const badgeWidth = badge ? visibleWidth(badge) + 4 : 0;
  const heading = truncate(title, Math.max(inner - 1 - badgeWidth, 0));
  const titleRule = repeatDash(width - 5 - visibleWidth(heading) - badgeWidth);
  const corner = badge
    ? `${paintBorder("─ ")}${theme.fg("muted", badge)}${paintBorder(" ─╮")}`
    : paintBorder("╮");
  const hints = truncate(footer ?? "", footerWidth(width));
  const bottom = footer
    ? `${paintBorder("╰─ ")}${theme.fg("muted", hints)} ${paintBorder(`${repeatDash(width - 5 - visibleWidth(hints))}╯`)}`
    : paintBorder(`╰${repeatDash(width - 2)}╯`);
  const lines = [
    `${paintBorder("╭─ ")}${theme.fg("accent", heading)} ${paintBorder(titleRule)}${corner}`,
    ...body.map((line) => `${paintBorder("│")} ${truncate(line, inner, true)} ${paintBorder("│")}`),
    bottom,
  ];
  if (width >= MIN_BOX_WIDTH) return lines;
  return lines.map((line) => truncateToWidth(line, Math.max(width, 0), ""));
}

export function justifyRow(left: string, right: string, width: number): string {
  const leftWidth = width - visibleWidth(right) - 1;
  if (!right || leftWidth < 1) return truncate(left, width);
  const leftPart = truncate(left, leftWidth);
  return `${leftPart}${" ".repeat(width - visibleWidth(leftPart) - visibleWidth(right))}${right}`;
}

export function drawNote(theme: Paint, text: string, width: number): string {
  return truncate(theme.fg("muted", text), width);
}
