import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export type Paint = Pick<Theme, "fg" | "bg">;

export type Edges = { title: string; badge?: string; footer?: string; focused?: boolean };

export const innerWidth = (width: number) => Math.max(width - 4, 0);

export const footerRoom = (width: number) => Math.max(innerWidth(width) - 1, 0);

export const cut = (text: string, width: number, pad = false) => truncateToWidth(text, width, "…", pad);

const NARROWEST_WHOLE_BOX = "╭─  ╮".length;

const BESIDE_A_BADGE = "╭─  ─  ─╮".length;

const dashes = (count: number) => "─".repeat(Math.max(count, 0));

export function frame(theme: Paint, edges: Edges, body: string[], width: number): string[] {
  const { title, footer, focused = false } = edges;
  const border = (text: string) => theme.fg(focused ? "accent" : "border", text);
  const inner = innerWidth(width);
  const badge = cut(edges.badge ?? "", Math.max(width - BESIDE_A_BADGE, 0));
  const badgeWidth = badge ? visibleWidth(badge) + 4 : 0;
  const heading = cut(title, Math.max(inner - 1 - badgeWidth, 0));
  const afterTitle = dashes(width - 5 - visibleWidth(heading) - badgeWidth);
  const corner = badge ? `${border("─ ")}${theme.fg("muted", badge)}${border(" ─╮")}` : border("╮");
  const hints = cut(footer ?? "", footerRoom(width));
  const bottom = footer
    ? `${border("╰─ ")}${theme.fg("muted", hints)} ${border(`${dashes(width - 5 - visibleWidth(hints))}╯`)}`
    : border(`╰${dashes(width - 2)}╯`);
  const drawn = [
    `${border("╭─ ")}${theme.fg("accent", heading)} ${border(afterTitle)}${corner}`,
    ...body.map((line) => `${border("│")} ${cut(line, inner, true)} ${border("│")}`),
    bottom,
  ];
  if (width >= NARROWEST_WHOLE_BOX) return drawn;
  return drawn.map((line) => truncateToWidth(line, Math.max(width, 0), ""));
}

export function spread(left: string, right: string, width: number): string {
  const room = width - visibleWidth(right) - 1;
  if (!right || room < 1) return cut(left, width);
  const kept = cut(left, room);
  return `${kept}${" ".repeat(width - visibleWidth(kept) - visibleWidth(right))}${right}`;
}

export function note(theme: Paint, text: string, width: number): string {
  return cut(theme.fg("muted", text), width);
}

export function listWithNote(
  theme: Paint,
  said: string | undefined,
  { width, rows }: { width: number; rows: number },
  list: (rows: number) => string[],
): string[] {
  return said ? [...list(rows - 1), note(theme, said, width)] : list(rows);
}
