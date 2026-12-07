import { BranchFollow } from "./branch-follow.ts";
import type { FailureReports } from "./failure-reports.ts";
import { listWithNote, type Paint } from "./frame.ts";
import type { Output } from "./output.ts";
import { badgeOf, CONFIRM, type Key, type Look, type Panel } from "./panel.ts";
import type { Pipeline } from "./pipeline.ts";
import { poll } from "./poll.ts";
import { RunRows } from "./run-rows.ts";
import { isRunning, type Run, type RunsView } from "./runs.ts";
import { Watch } from "./watch.ts";

const SETTLE_MS = 250;

export const RUNS_KEYS = { logs: CONFIRM, watch: "w", tellAgent: "t", refresh: "r" } as const;

export type RunsHost = {
  pipeline: Pick<Pipeline, "runsOn" | "logsOf" | "hasLogs">;
  notify(message: string, level: "info" | "error"): void;
  idleMs: number;
  watchMs: number;
  reports: FailureReports;
  showOutput(title: string, text: string, onClose: () => void): Output;
  reloadAll(): void;
  redraw(): void;
};

export class RunsPanel implements Panel {
  private readonly rows: RunRows;
  private heading = "Runs";
  private running = new Set<string>();
  private readonly following = new BranchFollow(SETTLE_MS, () => this.switchBranch());
  private watched?: Watch;
  private notice?: string;
  private stopPoll: () => void;
  private stopLogs = () => {};

  constructor(
    private readonly theme: Paint,
    private readonly host: RunsHost,
  ) {
    this.rows = new RunRows(theme);
    this.stopPoll = this.poll();
  }

  title(): string {
    return this.heading;
  }

  badge(): string {
    return badgeOf(this.rows.position(), this.host.reports);
  }

  summary(): string {
    return `Runs ${this.rows.summary()}`;
  }

  render(width: number, look: Look): string[] {
    const said = this.notice ?? this.rows.failure();
    return listWithNote(this.theme, said, { width, rows: look.rows }, (rows) =>
      this.rows.render(width, { ...look, rows, watched: this.watched?.run.id }),
    );
  }

  move(delta: number): boolean {
    this.notice = undefined;
    return this.rows.move(delta);
  }

  chooseRow(row: number): boolean {
    return this.rows.chooseRow(row);
  }

  toTop(): void {
    this.rows.toTop();
  }

  toBottom(): void {
    this.rows.toBottom();
  }

  keys(): Key[] {
    return [
      { key: RUNS_KEYS.logs, hint: "logs", act: () => this.showLogsOfChosen() },
      { key: RUNS_KEYS.watch, hint: "watch", act: () => this.watchChosen() },
      { key: RUNS_KEYS.tellAgent, hint: "tell agent", act: () => this.host.reports.flip() },
      { key: RUNS_KEYS.refresh, hint: "refresh", act: () => this.host.reloadAll() },
    ];
  }

  busy(): boolean {
    return this.running.size > 0;
  }

  follow(branch?: string): void {
    this.following.to(branch);
  }

  reload(): void {
    this.restartPoll();
  }

  stop(): void {
    this.following.stop();
    this.stopPoll();
    this.stopLogs();
  }

  private switchBranch(): void {
    this.watched = undefined;
    this.restartPoll();
  }

  doubleClicked(): void {
    this.showLogsOfChosen();
  }

  private showLogsOfChosen(): void {
    const { host } = this;
    const run = this.rows.chosen();
    if (!run) return;
    if (!host.pipeline.hasLogs) {
      this.notice = "This provider has no logs command";
      return;
    }
    this.stopLogs();
    const output = host.showOutput(`${run.name} logs`, "Loading logs…", () => this.stopLogs());
    this.stopLogs = poll(
      (signal) => host.pipeline.logsOf(run, signal),
      (logs) => {
        output.setText(logs);
        if (!this.running.has(run.id)) this.stopLogs();
      },
      () => host.watchMs,
    );
  }

  private watchChosen(): void {
    const run = this.rows.chosen();
    if (!run) return;
    const watchedAlready = run.id === this.watched?.run.id;
    if (!watchedAlready && !isRunning(run)) return;
    this.watched = watchedAlready ? undefined : new Watch(run);
    this.restartPoll();
  }

  private restartPoll(): void {
    this.following.showing(undefined);
    this.stopPoll();
    this.stopPoll = this.poll();
  }

  private poll(): () => void {
    const { host } = this;
    const everyMs = () => (this.watched ? host.watchMs : host.idleMs);
    return poll(
      (signal) => host.pipeline.runsOn(this.following.branch, signal),
      (view) => this.show(view),
      everyMs,
    );
  }

  private show(view: RunsView): void {
    if (this.watched && view.items) this.checkWatched(this.watched, view.items, view.branch);
    this.rows.show(view);
    this.following.showing(view.branch);
    this.heading = view.branch ? `Runs · ${view.branch}` : "Runs";
    if (view.items) this.running = new Set(view.items.filter(isRunning).map((run) => run.id));
    this.host.redraw();
  }

  private checkWatched(watched: Watch, runs: Run[], branch: string): void {
    const outcome = watched.outcomeOn(branch, runs);
    if (!outcome) return;
    this.watched = undefined;
    this.host.notify(outcome.said, outcome.level);
    if (outcome.failure) this.host.reports.report(outcome.failure);
  }
}
