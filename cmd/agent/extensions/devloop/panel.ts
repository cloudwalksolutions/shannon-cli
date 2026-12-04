import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Run, Status } from "./runs.ts";

export type Paint = { fg(token: string, text: string): string };

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const ICONS: Record<Exclude<Status, "running">, [token: string, glyph: string]> = {
  pass: ["success", "✓"],
  fail: ["error", "✗"],
  skipped: ["muted", "⊘"],
  unknown: ["warning", "?"],
};

export type RunsView = { branch: string; runs?: Run[]; error?: string };

export class RunsPanel {
  private view: RunsView = { branch: "" };
  private frame = 0;

  constructor(private readonly theme: Paint) {}

  show(view: RunsView): void {
    this.view = view;
  }

  tick(): void {
    this.frame = (this.frame + 1) % SPINNER.length;
  }

  render(width: number): string[] {
    const { branch, runs, error } = this.view;
    if (error) return wrapTextWithAnsi(this.theme.fg("error", error), width);
    if (!runs) return [this.note(`Loading runs for ${branch}…`, width)];
    if (runs.length === 0) return [this.note(`No runs for ${branch}`, width)];
    return runs.map((run) => truncateToWidth(`${this.icon(run.status)} ${run.name}`, width));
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
