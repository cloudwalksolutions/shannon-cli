import type { Paint } from "./frame.ts";
import { poll } from "./poll.ts";
import type { Run, RunsView, Status } from "./runs.ts";
import { RunsPanel } from "./runs-panel.ts";
import type { Key, Look, Section } from "./section.ts";
import { describeRunFailure } from "./tell-agent.ts";
import type { Toggle } from "./toggle.ts";

const ENDED: Record<Status, string> = {
  running: "is running",
  pass: "passed",
  fail: "failed",
  skipped: "was skipped",
  unknown: "ended",
};

export type RunsHost = {
  loadRuns(branch: string | undefined, signal: AbortSignal): Promise<RunsView>;
  notify(message: string, level: "info" | "error"): void;
  tell(message: string): void;
  idleMs: number;
  watchMs: number;
  tellAgent: Toggle;
  changed(): void;
};

export class RunsSection implements Section {
  private readonly panel: RunsPanel;
  private heading = "Runs";
  private anyRunning = false;
  private followed?: string;
  private watched?: Run;
  private stopPoll: () => void;

  constructor(
    theme: Paint,
    private readonly host: RunsHost,
  ) {
    this.panel = new RunsPanel(theme);
    this.stopPoll = this.poll();
  }

  title(): string {
    return this.host.tellAgent.isOn() ? `${this.heading} · tell agent` : this.heading;
  }

  render(width: number, look: Look): string[] {
    return this.panel.render(width, { ...look, watched: this.watched?.id });
  }

  move(delta: number): void {
    this.panel.move(delta);
  }

  keys(): Key[] {
    return [
      { key: "w", act: () => this.watchChosen() },
      { key: "t", act: () => this.host.tellAgent.flip() },
    ];
  }

  busy(): boolean {
    return this.anyRunning;
  }

  follow(branch?: string): void {
    if (branch === this.followed) return;
    this.followed = branch;
    this.watched = undefined;
    this.restartPoll();
  }

  stop(): void {
    this.stopPoll();
  }

  private watchChosen(): void {
    const run = this.panel.chosen();
    if (run?.status !== "running") return;
    this.watched = run;
    this.restartPoll();
  }

  private restartPoll(): void {
    this.stopPoll();
    this.stopPoll = this.poll();
  }

  private poll(): () => void {
    const { followed, host } = this;
    const everyMs = () => (this.watched ? host.watchMs : host.idleMs);
    return poll(
      (signal) => host.loadRuns(followed, signal),
      (view) => this.show(view),
      everyMs,
    );
  }

  private show(view: RunsView): void {
    if (this.watched && view.runs) this.checkWatched(this.watched, view.runs, view.branch);
    this.panel.show(view);
    this.heading = view.branch ? `Runs · ${view.branch}` : "Runs";
    this.anyRunning = view.runs?.some((run) => run.status === "running") ?? false;
    this.host.changed();
  }

  private checkWatched(watched: Run, runs: Run[], branch: string): void {
    const now = runs.find((run) => run.id === watched.id);
    if (now?.status === "running") return;
    this.watched = undefined;
    if (now) this.ended(now, branch);
    else this.host.notify(`Stopped watching ${watched.name}: it is no longer listed on ${branch}`, "info");
  }

  private ended(run: Run, branch: string): void {
    this.host.notify(`Run ${run.name} ${ENDED[run.status]} on ${branch}`, run.status === "fail" ? "error" : "info");
    if (run.status === "fail" && this.host.tellAgent.isOn()) this.host.tell(describeRunFailure(run, branch));
  }
}
