import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { note, type Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import type { Run, RunsView } from "./runs.ts";
import { Selection } from "./selection.ts";

type Look = { focused: boolean; spin: number; rows: number; watched?: string };

export class RunsPanel {
  private view: RunsView = { branch: "" };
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

  render(width: number, { focused, spin, rows, watched }: Look): string[] {
    const { theme } = this;
    const { branch, runs, error } = this.view;
    if (error) return wrapTextWithAnsi(theme.fg("error", error), width);
    if (!runs) return [note(theme, `Loading runs for ${branch}…`, width)];
    if (runs.length === 0) return [note(theme, `No runs for ${branch}`, width)];
    return this.selection.inView(rows).map((run) => {
      const watching = run.id === watched ? theme.fg("muted", " · watching") : "";
      const line = truncateToWidth(`${statusIcon(theme, run.status, spin)} ${run.name}${watching}`, width);
      return focused && run === this.chosen() ? theme.bg("selectedBg", line) : line;
    });
  }
}
