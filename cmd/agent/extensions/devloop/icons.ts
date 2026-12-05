import type { ThemeColor } from "@earendil-works/pi-coding-agent";
import type { Paint } from "./frame.ts";
import type { Status } from "./runs.ts";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const ICONS: Record<Exclude<Status, "running"> | "idle", [token: ThemeColor, glyph: string]> = {
  pass: ["success", "✓"],
  fail: ["error", "✗"],
  skipped: ["muted", "⊘"],
  unknown: ["warning", "?"],
  idle: ["muted", "·"],
};

export function statusIcon(theme: Paint, status: Status | "idle", spin: number): string {
  if (status === "running") return theme.fg("accent", SPINNER[spin % SPINNER.length]);
  const [token, glyph] = ICONS[status];
  return theme.fg(token, glyph);
}
