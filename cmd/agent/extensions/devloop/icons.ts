import type { ThemeColor } from "@earendil-works/pi-coding-agent";
import type { Paint } from "./panel.ts";
import type { Status } from "./runs.ts";

export const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const ICONS: Record<Exclude<Status, "running"> | "idle", [token: ThemeColor, glyph: string]> = {
  pass: ["success", "✓"],
  fail: ["error", "✗"],
  skipped: ["muted", "⊘"],
  unknown: ["warning", "?"],
  idle: ["muted", "·"],
};

export function statusIcon(theme: Paint, status: Status | "idle", frame: number): string {
  if (status === "running") return theme.fg("accent", SPINNER[frame]);
  const [token, glyph] = ICONS[status];
  return theme.fg(token, glyph);
}
