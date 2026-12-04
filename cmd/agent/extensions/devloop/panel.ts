import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Run, Status } from "./runs.ts";

export type Paint = Pick<Theme, "fg" | "bg">;

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const ICONS: Record<Exclude<Status, "running">, [token: ThemeColor, glyph: string]> = {
  pass: ["success", "✓"],
  fail: ["error", "✗"],
  skipped: ["muted", "⊘"],
  unknown: ["warning", "?"],
};

export type RunsView = { branch: string; runs?: Run[]; error?: string };

export class RunsPanel {
  focused = false;
  private view: RunsView = { branch: "" };
  private frame = 0;
  private selected = 0;

  constructor(private readonly theme: Paint) {}

  show(view: RunsView): void {
    const chosen = this.view.runs?.[this.selected]?.id;
    this.view = view;
    const kept = view.runs?.findIndex((run) => run.id === chosen) ?? -1;
    if (kept >= 0) this.selected = kept;
    else this.move(0);
  }

  move(delta: number): void {
    const last = (this.view.runs?.length ?? 1) - 1;
    this.selected = Math.min(Math.max(this.selected + delta, 0), last);
  }

  tick(): void {
    this.frame = (this.frame + 1) % SPINNER.length;
  }

  render(width: number): string[] {
    const { branch, runs, error } = this.view;
    if (error) return wrapTextWithAnsi(this.theme.fg("error", error), width);
    if (!runs) return [this.note(`Loading runs for ${branch}…`, width)];
    if (runs.length === 0) return [this.note(`No runs for ${branch}`, width)];
    return runs.map((run, index) => {
      const line = truncateToWidth(`${this.icon(run.status)} ${run.name}`, width);
      return this.focused && index === this.selected ? this.theme.bg("selectedBg", line) : line;
    });
  }

  private icon(status: Status): string {
    if (status === "running") return this.theme.fg("accent", SPINNER[this.frame]);
    const [token, glyph] = ICONS[status];
    return this.theme.fg(token, glyph);
  }

  private note(text: string, width: number): string {
    return truncateToWidth(this.theme.fg("muted", text), width);
  }

  invalidate(): void {}
}
