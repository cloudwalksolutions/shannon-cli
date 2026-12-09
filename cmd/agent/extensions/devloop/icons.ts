import type { ThemeColor } from "@earendil-works/pi-coding-agent";
import type { Paint } from "./frame.ts";
import type { Status } from "./runs.ts";
import type { RunnerStatus } from "./test-runner.ts";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

type IconStatus = Status | RunnerStatus | "up" | "elsewhere";

const ICONS: Record<Exclude<IconStatus, "running">, [token: ThemeColor, glyph: string]> = {
  pass: ["success", "✓"],
  fail: ["error", "✗"],
  stopped: ["muted", "■"],
  stopping: ["warning", "■"],
  skipped: ["muted", "⊘"],
  unknown: ["warning", "?"],
  idle: ["muted", "·"],
  up: ["success", "●"],
  elsewhere: ["muted", "◌"],
};

export function drawStatusIcon(theme: Paint, status: IconStatus, spin: number): string {
  if (status === "running") return theme.fg("accent", SPINNER[spin % SPINNER.length]);
  const [token, glyph] = ICONS[status];
  return theme.fg(token, glyph);
}
