import { BranchFollow } from "./branch-follow.ts";
import type { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import { LogView } from "./log-view.ts";
import type { Output } from "./output.ts";
import { CONFIRM, formatBadge, type Key, type Look, type Panel, RowsPanel } from "./panel.ts";
import type { Pipeline } from "./pipeline.ts";
import { type Polling, poll } from "./poll.ts";
import { RunRows } from "./run-rows.ts";
import { isRunning, type Run, type RunsView } from "./runs.ts";
import { type Outcome, WatchedRuns } from "./watch.ts";

const BRANCH_SETTLE_MS = 250;

export const RUNS_KEYS = { logs: CONFIRM, watch: "w", tellAgent: "t" } as const;

export type RunsHost = {
  pipeline: Pick<Pipeline, "listRuns" | "readLogs" | "lookUp">;
  notify(message: string, level: "info" | "error"): void;
  idleMs: number;
  watchMs: number;
  reports: FailureReports;
  showOutput(title: string, text: string, onClose: () => void): Output;
  redraw(): void;
};

export class RunsPanel extends RowsPanel<Run, RunRows> implements Panel {
  private branch = "";
  private runningIds = new Set<string>();
  private readonly branchFollow = new BranchFollow(BRANCH_SETTLE_MS, () => this.restartPoll());
  private readonly watchedRuns: WatchedRuns;
  private readonly polling: Polling;
  private logView?: LogView;

  constructor(
    theme: Paint,
    private readonly host: RunsHost,
  ) {
    super(theme, new RunRows(theme));
    this.watchedRuns = new WatchedRuns(host.pipeline);
    this.polling = this.startPoll();
  }

  title(): string {
    return this.branch ? `Runs · ${this.branch}` : "Runs";
  }

  badge(): string {
    return formatBadge(this.rows.position(), this.host.reports);
  }

  summary(): string {
    return `Runs ${this.rows.summary()}`;
  }

  render(width: number, look: Look): string[] {
    return this.rows.render(width, { ...look, isWatched: (run) => this.watchedRuns.includes(run, this.branch) });
  }

  keys(): Key[] {
    return [
      { key: RUNS_KEYS.logs, hint: "logs", act: () => this.showChosenLogs() },
      { key: RUNS_KEYS.watch, hint: "watch", act: () => this.toggleChosenWatch() },
      { key: RUNS_KEYS.tellAgent, hint: "tell agent", act: () => this.host.reports.toggle() },
    ];
  }

  isBusy(): boolean {
    return this.runningIds.size > 0;
  }

  follow(branch?: string): void {
    this.branchFollow.follow(branch);
  }

  refresh(): void {
    this.restartPoll();
  }

  close(): void {
    this.branchFollow.stop();
    this.polling.stop();
    this.logView?.stop();
  }

  handleDoubleClick(): void {
    this.showChosenLogs();
  }

  private showChosenLogs(): void {
    const { host } = this;
    const run = this.rows.chosen();
    if (!run) return;
    this.logView?.stop();
    this.logView = new LogView(run, {
      readLogs: (chosenRun, signal) => host.pipeline.readLogs(chosenRun, signal),
      showOutput: host.showOutput,
      isRunning: ({ id }) => this.runningIds.has(id),
      intervalMs: host.watchMs,
    });
  }

  private toggleChosenWatch(): void {
    const run = this.rows.chosen();
    if (run && this.watchedRuns.toggle(run, this.branch)) this.restartPoll();
  }

  private restartPoll(): void {
    this.branchFollow.setShown(undefined);
    this.polling.restart();
  }

  private startPoll(): Polling {
    const { host } = this;
    const readIntervalMs = () => (this.watchedRuns.hasAny ? host.watchMs : host.idleMs);
    return poll(
      (signal) => this.watchedRuns.refresh(this.branchFollow.branch, signal),
      ({ view, outcomes }) => this.show(view, outcomes),
      readIntervalMs,
    );
  }

  private show(view: RunsView, outcomes: Outcome[]): void {
    for (const { message, level, failure } of outcomes) {
      this.host.notify(message, level);
      if (failure) this.host.reports.report(failure);
    }
    this.rows.show(view);
    this.branchFollow.setShown(view.branch);
    this.branch = view.branch;
    if (view.items) this.runningIds = new Set(view.items.filter(isRunning).map((run) => run.id));
    this.host.redraw();
  }
}
