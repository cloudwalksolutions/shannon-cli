import type { Prompts } from "./ask.ts";
import { BranchRuns, type BranchRunsHost } from "./branch-runs.ts";
import type { Paint } from "./frame.ts";
import { formatBadge, type Key, type Look, type Panel, RowsPanel } from "./panel.ts";
import { RunRows } from "./run-rows.ts";
import type { Run, RunsView } from "./runs.ts";

export const RUNS_KEYS = { logs: "f", open: "o", watch: "w", tellAgent: "t", autoTell: "shift+t" } as const;

export type RunsHost = BranchRunsHost & {
  openInBrowser(url: string): Promise<string | undefined>;
  redraw(): void;
  prompts: Prompts;
};

export class RunsPanel extends RowsPanel<Run, RunRows> implements Panel {
  private readonly runs: BranchRuns;

  constructor(
    theme: Paint,
    private readonly host: RunsHost,
  ) {
    super(theme, new RunRows(theme));
    this.runs = new BranchRuns(host, undefined, (view) => this.show(view));
  }

  title(): string {
    const branch = this.runs.view?.branch;
    return branch ? `Runs · ${branch}` : "Runs";
  }

  badge(): string {
    return formatBadge(this.rows.position(), this.host.reports);
  }

  summary(): string {
    return `Runs ${this.rows.summary()}`;
  }

  render(width: number, look: Look): string[] {
    return this.rows.render(width, { ...look, isWatched: (run) => this.runs.isWatched(run) });
  }

  keys(): Key[] {
    return [
      { key: RUNS_KEYS.logs, hint: "logs", act: () => this.showChosenLogs() },
      { key: RUNS_KEYS.open, hint: "open", act: () => void this.openChosen() },
      { key: RUNS_KEYS.watch, hint: "watch", act: () => this.toggleChosenWatch() },
      {
        key: RUNS_KEYS.tellAgent,
        hint: "tell agent",
        act: this.actOnChosen((run) => this.runs.tellAgent(run, this.host.prompts)),
      },
      { key: RUNS_KEYS.autoTell, hint: "auto-tell", act: () => this.host.reports.toggleAutoTell() },
    ];
  }

  isBusy(): boolean {
    return this.runs.hasRunning;
  }

  refresh(): void {
    this.runs.refresh();
  }

  close(): void {
    this.runs.close();
  }

  handleDoubleClick(): void {
    this.showChosenLogs();
  }

  private showChosenLogs(): void {
    const run = this.rows.chosen();
    if (run) this.runs.showLogs(run);
  }

  private async openChosen(): Promise<void> {
    const run = this.rows.chosen();
    if (!run) return;
    this.rows.setNote(run.url ? await this.host.openInBrowser(run.url) : `${run.name} has no page to open`);
    this.host.redraw();
  }

  private toggleChosenWatch(): void {
    const run = this.rows.chosen();
    if (run) this.runs.toggleWatch(run);
  }

  private show(view: RunsView): void {
    this.rows.show(view);
    this.host.redraw();
  }
}
