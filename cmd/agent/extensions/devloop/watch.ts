import type { Pipeline } from "./pipeline.ts";
import { isRunning, type Run, type RunsView, type Status } from "./runs.ts";

const STATUS_VERBS: Record<Status, string> = {
  running: "is running",
  pass: "passed",
  fail: "failed",
  skipped: "was skipped",
  unknown: "ended",
};

export function buildRunReport(run: Run, branch: string): string {
  const message = `Pipeline run ${run.name} ${STATUS_VERBS[run.status]} on ${branch}`;
  return run.url ? `${message}: ${run.url}` : message;
}

type RunLookups = Map<string, Run | Error | undefined>;

export type Outcome = { message: string; level: "info" | "error"; runId?: string; report?: string };

export class Watch {
  constructor(
    readonly run: Run,
    readonly branch: string,
  ) {}

  findOutcome(listed: Run[], lookups: RunLookups = new Map()): Outcome | undefined {
    const { branch } = this;
    const current = listed.find((run) => run.id === this.run.id) ?? lookups.get(this.run.id);
    const { name } = this.run;
    if (current instanceof Error)
      return {
        message: `Stopped watching ${name} on ${branch}: ${current.message}`,
        level: "info",
      };
    if (!current)
      return {
        message: `Stopped watching ${name}: it is no longer listed on ${branch}`,
        level: "info",
      };
    if (isRunning(current)) return undefined;
    const message = `Run ${current.name} ${STATUS_VERBS[current.status]} on ${branch}`;
    const level = current.status === "fail" ? "error" : "info";
    return { message, level, runId: this.run.id, report: buildRunReport(current, branch) };
  }
}

type RefreshResult = { view: RunsView; outcomes: Outcome[] };

export class WatchedRuns {
  private watches: Watch[] = [];

  constructor(private readonly pipeline: Pick<Pipeline, "listRuns" | "lookUp">) {}

  get hasAny(): boolean {
    return this.watches.length > 0;
  }

  includes(run: Run, branch: string): boolean {
    return this.watches.some((watch) => watch.run.id === run.id && watch.branch === branch);
  }

  toggle(run: Run, branch: string): boolean {
    if (this.includes(run, branch)) {
      this.watches = this.watches.filter(
        (watch) => watch.run.id !== run.id || watch.branch !== branch,
      );
      return true;
    }
    if (!isRunning(run)) return false;
    this.watches.push(new Watch(run, branch));
    return true;
  }

  async refresh(followedBranch: string | undefined, signal: AbortSignal): Promise<RefreshResult> {
    const view = await this.pipeline.listRuns(followedBranch, signal);
    const otherBranches = this.listOtherBranches(view.branch);
    const views = [
      view,
      ...(await Promise.all(otherBranches.map((branch) => this.pipeline.listRuns(branch, signal)))),
    ];
    const lookups = await this.lookUpMissingRuns(views, signal);
    const outcomes = views.flatMap(({ branch, items }) =>
      items ? this.removeEnded(branch, items, lookups) : [],
    );
    return { view, outcomes };
  }

  private listOtherBranches(branch: string): string[] {
    const others = this.watches
      .map((watch) => watch.branch)
      .filter((watched) => watched !== branch);
    return [...new Set(others)];
  }

  private async lookUpMissingRuns(views: RunsView[], signal: AbortSignal): Promise<RunLookups> {
    const missing = views.flatMap(({ branch, items }) =>
      items ? this.listMissingRuns(branch, items) : [],
    );
    const lookUp = (run: Run) => this.pipeline.lookUp(run, signal).catch((error: Error) => error);
    return new Map(
      await Promise.all(missing.map(async (run) => [run.id, await lookUp(run)] as const)),
    );
  }

  private listMissingRuns(branch: string, listed: Run[]): Run[] {
    return this.watches
      .filter((watch) => watch.branch === branch && !listed.some((run) => run.id === watch.run.id))
      .map((watch) => watch.run);
  }

  private removeEnded(branch: string, listed: Run[], lookups: RunLookups): Outcome[] {
    const ended = this.watches
      .filter((watch) => watch.branch === branch)
      .flatMap((watch) => {
        const outcome = watch.findOutcome(listed, lookups);
        return outcome ? [{ watch, outcome }] : [];
      });
    this.watches = this.watches.filter((watch) => !ended.some((entry) => entry.watch === watch));
    return ended.map((entry) => entry.outcome);
  }
}
