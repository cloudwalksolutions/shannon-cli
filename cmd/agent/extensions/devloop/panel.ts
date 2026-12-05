import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { SPINNER, statusIcon } from "./icons.ts";
import type { Run, Status } from "./runs.ts";
import { Selection } from "./selection.ts";

export type Paint = Pick<Theme, "fg" | "bg">;

export type RunsView = { branch: string; runs?: Run[]; error?: string };

export class RunsPanel {
  focused = false;
  watched?: string;
  private view: RunsView = { branch: "" };
  private frame = 0;
  private readonly selection = new Selection<Run>((run) => run.id);

  constructor(private readonly theme: Paint) {}

  show(view: RunsView): void {
    this.view = view;
    this.selection.set(view.runs ?? []);
  }

  move(delta: number): void {
    this.selection.move(delta);
  }

  chosen(): Run | undefined {
    return this.selection.chosen();
  }

  tick(): void {
    this.frame = (this.frame + 1) % SPINNER.length;
  }

  render(width: number): string[] {
    const { branch, runs, error } = this.view;
    if (error) return wrapTextWithAnsi(this.theme.fg("error", error), width);
    if (!runs) return [this.note(`Loading runs for ${branch}…`, width)];
    if (runs.length === 0) return [this.note(`No runs for ${branch}`, width)];
    return runs.map((run) => {
      const watching = run.id === this.watched ? this.theme.fg("muted", " · watching") : "";
      const line = truncateToWidth(`${this.icon(run.status)} ${run.name}${watching}`, width);
      return this.focused && run === this.selection.chosen() ? this.theme.bg("selectedBg", line) : line;
    });
  }

  private icon(status: Status): string {
    return statusIcon(this.theme, status, this.frame);
  }

  private note(text: string, width: number): string {
    return truncateToWidth(this.theme.fg("muted", text), width);
  }

  invalidate(): void {}
}
