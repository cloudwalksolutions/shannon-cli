import type { FailureReports } from "./failure-reports.ts";
import { note, type Paint } from "./frame.ts";
import type { Output } from "./output.ts";
import type { Pipeline } from "./pipeline.ts";
import { poll } from "./poll.ts";
import type { Run, RunsView } from "./runs.ts";
import { RunsPanel } from "./runs-panel.ts";
import { badgeOf, CONFIRM, type Key, type Look, type Section } from "./section.ts";
import { Watch } from "./watch.ts";

const SETTLE_MS = 250;

export type RunsHost = {
  pipeline: Pick<Pipeline, "runsOn" | "logsOf" | "hasLogs">;
  notify(message: string, level: "info" | "error"): void;
  idleMs: number;
  watchMs: number;
  reports: FailureReports;
  showOutput(title: string, text: string, onClose: () => void): Output;
  refresh(): void;
  changed(): void;
};

export class RunsSection implements Section {
  private readonly panel: RunsPanel;
  private heading = "Runs";
  private running = new Set<string>();
  private followed?: string;
  private shown?: string;
  private watched?: Watch;
  private notice?: string;
  private settling?: ReturnType<typeof setTimeout>;
  private stopPoll: () => void;

  constructor(
    private readonly theme: Paint,
    private readonly host: RunsHost,
  ) {
    this.panel = new RunsPanel(theme);
    this.stopPoll = this.poll();
  }

  title(): string {
    return this.heading;
  }

  badge(): string {
    return badgeOf(this.panel.position(), this.host.reports);
  }

  render(width: number, look: Look): string[] {
    const { notice } = this;
    const rows = notice ? look.rows - 1 : look.rows;
    const listed = this.panel.render(width, { ...look, rows, watched: this.watched?.run.id });
    return notice ? [...listed, note(this.theme, notice, width)] : listed;
  }

  move(delta: number): boolean {
    this.notice = undefined;
    return this.panel.move(delta);
  }

  chooseRow(row: number): void {
    this.panel.chooseRow(row);
  }

  toTop(): void {
    this.panel.toTop();
  }

  toBottom(): void {
    this.panel.toBottom();
  }

  keys(): Key[] {
    return [
      { key: CONFIRM, hint: "logs", act: () => this.actOnChosen() },
      { key: "w", hint: "watch", act: () => this.watchChosen() },
      { key: "t", hint: "tell agent", act: () => this.host.reports.flip() },
      { key: "r", hint: "refresh", act: () => this.host.refresh() },
    ];
  }

  busy(): boolean {
    return this.running.size > 0;
  }

  follow(branch?: string): void {
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.followNow(branch), SETTLE_MS);
  }

  refresh(): void {
    this.restartPoll();
  }

  stop(): void {
    clearTimeout(this.settling);
    this.stopPoll();
  }

  private followNow(branch?: string): void {
    const alreadyShown = branch === this.followed || branch === this.shown;
    this.followed = branch;
    if (alreadyShown) return;
    this.watched = undefined;
    this.restartPoll();
  }

  actOnChosen(): void {
    const { host } = this;
    const run = this.panel.chosen();
    if (!run) return;
    if (!host.pipeline.hasLogs) {
      this.notice = "This provider has no logs command";
      return;
    }
    let stop = () => {};
    const output = host.showOutput(`${run.name} logs`, "Loading logs…", () => stop());
    stop = poll(
      (signal) => host.pipeline.logsOf(run, signal),
      (logs) => {
        output.setText(logs);
        if (!this.running.has(run.id)) stop();
      },
      () => host.watchMs,
    );
  }

  private watchChosen(): void {
    const run = this.panel.chosen();
    if (!run) return;
    const watchedAlready = run.id === this.watched?.run.id;
    if (!watchedAlready && run.status !== "running") return;
    this.watched = watchedAlready ? undefined : new Watch(run);
    this.restartPoll();
  }

  private restartPoll(): void {
    this.shown = undefined;
    this.stopPoll();
    this.stopPoll = this.poll();
  }

  private poll(): () => void {
    const { followed, host } = this;
    const everyMs = () => (this.watched ? host.watchMs : host.idleMs);
    return poll(
      (signal) => host.pipeline.runsOn(followed, signal),
      (view) => this.show(view),
      everyMs,
    );
  }

  private show(view: RunsView): void {
    if (this.watched && view.runs) this.checkWatched(this.watched, view.runs, view.branch);
    this.panel.show(view);
    this.shown = view.branch;
    this.heading = view.branch ? `Runs · ${view.branch}` : "Runs";
    const running = view.runs?.filter((run) => run.status === "running") ?? [];
    this.running = new Set(running.map((run) => run.id));
    this.host.changed();
  }

  private checkWatched(watched: Watch, runs: Run[], branch: string): void {
    const outcome = watched.outcomeOn(branch, runs);
    if (!outcome) return;
    this.watched = undefined;
    this.host.notify(outcome.said, outcome.level);
    if (outcome.failure) this.host.reports.report(outcome.failure);
  }
}
