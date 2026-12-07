import { BranchFollow } from "./branch-follow.ts";
import type { FailureReports } from "./failure-reports.ts";
import { listWithNote, type Paint } from "./frame.ts";
import { LogView } from "./log-view.ts";
import type { Output } from "./output.ts";
import { badgeOf, CONFIRM, type Key, type Look, type Panel } from "./panel.ts";
import type { Pipeline } from "./pipeline.ts";
import { type Polling, poll } from "./poll.ts";
import { RunRows } from "./run-rows.ts";
import { isRunning, type Run, type RunsView } from "./runs.ts";
import { type LookedUp, Watches } from "./watch.ts";

const SETTLE_MS = 250;

export const RUNS_KEYS = { logs: CONFIRM, watch: "w", tellAgent: "t" } as const;

export type RunsHost = {
  pipeline: Pick<Pipeline, "runsOn" | "logsOf" | "hasLogs" | "lookUp" | "canLookUpRuns">;
  notify(message: string, level: "info" | "error"): void;
  idleMs: number;
  watchMs: number;
  reports: FailureReports;
  showOutput(title: string, text: string, onClose: () => void): Output;
  redraw(): void;
};

export class RunsPanel implements Panel {
  private readonly rows: RunRows;
  private branch = "";
  private running = new Set<string>();
  private readonly following = new BranchFollow(SETTLE_MS, () => this.restartPoll());
  private readonly watches = new Watches();
  private notice?: string;
  private readonly polling: Polling;
  private logs?: LogView;

  constructor(
    private readonly theme: Paint,
    private readonly host: RunsHost,
  ) {
    this.rows = new RunRows(theme);
    this.polling = this.poll();
  }

  title(): string {
    return this.branch ? `Runs · ${this.branch}` : "Runs";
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
      this.rows.render(width, { ...look, rows, isWatched: (run) => this.watches.includes(run, this.branch) }),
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
    this.polling.stop();
    this.logs?.stop();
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
    this.logs?.stop();
    this.logs = new LogView(run, {
      logsOf: (ofRun, signal) => host.pipeline.logsOf(ofRun, signal),
      showOutput: host.showOutput,
      isRunning: ({ id }) => this.running.has(id),
      everyMs: host.watchMs,
    });
  }

  private watchChosen(): void {
    const run = this.rows.chosen();
    if (!run) return;
    if (this.watches.includes(run, this.branch)) this.watches.stop(run, this.branch);
    else if (isRunning(run)) this.watches.start(run, this.branch);
    else return;
    this.restartPoll();
  }

  private restartPoll(): void {
    this.following.showing(undefined);
    this.polling.restart();
  }

  private poll(): Polling {
    const { host } = this;
    const everyMs = () => (this.watches.any ? host.watchMs : host.idleMs);
    const runsShownAndWatched = async (signal: AbortSignal) => {
      const shown = await host.pipeline.runsOn(this.following.branch, signal);
      const elsewhere = this.watches.branchesOtherThan(shown.branch);
      const views = [shown, ...(await Promise.all(elsewhere.map((branch) => host.pipeline.runsOn(branch, signal))))];
      return { views, lookedUp: await this.lookUpWatchedRunsMissingFrom(views, signal) };
    };
    return poll(runsShownAndWatched, ({ views, lookedUp }) => this.show(views, lookedUp), everyMs);
  }

  private async lookUpWatchedRunsMissingFrom(views: RunsView[], signal: AbortSignal): Promise<LookedUp> {
    const { pipeline } = this.host;
    if (!pipeline.canLookUpRuns) return new Map();
    const missing = views.flatMap(({ branch, items }) => (items ? this.watches.missingFrom(branch, items) : []));
    const lookUp = (run: Run) => pipeline.lookUp(run, signal).catch((error: Error) => error);
    return new Map(await Promise.all(missing.map(async (run) => [run.id, await lookUp(run)] as const)));
  }

  private show([view, ...watchedElsewhere]: RunsView[], lookedUp: LookedUp): void {
    for (const { branch, items } of [view, ...watchedElsewhere]) {
      if (items) this.sayHowWatchedRunsEnded(branch, items, lookedUp);
    }
    this.rows.show(view);
    this.following.showing(view.branch);
    this.branch = view.branch;
    if (view.items) this.running = new Set(view.items.filter(isRunning).map((run) => run.id));
    this.host.redraw();
  }

  private sayHowWatchedRunsEnded(branch: string, runs: Run[], lookedUp: LookedUp): void {
    for (const outcome of this.watches.endThoseOver(branch, runs, lookedUp)) {
      this.host.notify(outcome.said, outcome.level);
      if (outcome.failure) this.host.reports.report(outcome.failure);
    }
  }
}
