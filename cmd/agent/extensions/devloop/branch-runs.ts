import type { AgentReports } from "./agent-reports.ts";
import { LogView } from "./log-view.ts";
import type { ShowOutput } from "./output.ts";
import type { Pipeline } from "./pipeline.ts";
import { type Polling, poll } from "./poll.ts";
import { isRunning, type Run, type RunsView } from "./runs.ts";
import { buildRunReport, type Outcome, WatchedRuns } from "./watch.ts";

export type BranchRunsHost = {
  pipeline: Pick<Pipeline, "listRuns" | "readLogs" | "lookUp" | "buildLogsCommand">;
  notify(message: string, level: "info" | "error"): void;
  idleMs: number;
  watchMs: number;
  reports: AgentReports;
  showOutput: ShowOutput;
};

export class BranchRuns {
  private latest?: RunsView;
  private runningIds = new Set<string>();
  private readonly watchedRuns: WatchedRuns;
  private readonly polling: Polling;
  private logView?: LogView;

  constructor(
    private readonly host: BranchRunsHost,
    private readonly branch: string | undefined,
    private readonly onChange: (view: RunsView) => void,
  ) {
    this.watchedRuns = new WatchedRuns(host.pipeline);
    this.polling = this.startPoll();
  }

  get view(): RunsView | undefined {
    return this.latest;
  }

  get hasRunning(): boolean {
    return this.runningIds.size > 0;
  }

  isWatched(run: Run): boolean {
    return this.latest !== undefined && this.watchedRuns.includes(run, this.latest.branch);
  }

  async tellAgent(run: Run): Promise<void> {
    if (this.latest) await this.host.reports.tellAgent(buildRunReport(run, this.latest.branch));
  }

  isTelling(run: Run): boolean {
    return this.host.reports.isAutoTelling(run.id);
  }

  toggleAutoTell(run: Run): void {
    const { reports } = this.host;
    reports.toggleAutoTell(run.id);
    if (reports.isAutoTelling(run.id) && !this.isWatched(run)) this.toggleWatch(run);
  }

  toggleWatch(run: Run): void {
    if (this.latest && this.watchedRuns.toggle(run, this.latest.branch)) this.polling.restart();
  }

  showLogs(run: Run): void {
    const { host } = this;
    this.logView?.stop();
    this.logView = new LogView(run, {
      readLogs: (chosenRun, signal) => host.pipeline.readLogs(chosenRun, signal),
      showOutput: host.showOutput,
      reports: host.reports,
      isRunning: ({ id }) => this.runningIds.has(id),
      intervalMs: host.watchMs,
    });
  }

  refresh(): void {
    this.polling.restart();
  }

  close(): void {
    this.polling.stop();
    this.logView?.stop();
  }

  private startPoll(): Polling {
    const { host } = this;
    const readIntervalMs = () => (this.watchedRuns.hasAny || this.hasRunning ? host.watchMs : host.idleMs);
    return poll(
      (signal) => this.watchedRuns.refresh(this.branch, signal),
      ({ view, outcomes }) => this.show(view, outcomes),
      readIntervalMs,
    );
  }

  private show(view: RunsView, outcomes: Outcome[]): void {
    for (const { message, level, runId, report } of outcomes) {
      this.host.notify(message, level);
      if (!runId || !report) continue;
      const command = this.host.pipeline.buildLogsCommand(runId);
      const failure = level === "error" ? { name: runId, command, report, isExpected: false } : undefined;
      this.host.reports.reportFinish(runId, report, failure);
    }
    this.latest = view;
    if (view.items) this.runningIds = new Set(view.items.filter(isRunning).map((run) => run.id));
    this.onChange(view);
  }
}
