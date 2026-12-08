import type { Pipeline } from "./pipeline.ts";
import { isRunning, type Run, type RunsView, type Status } from "./runs.ts";

function failureReport(run: Run, branch: string): string {
  const failed = `Pipeline run ${run.name} failed on ${branch}`;
  return run.url ? `${failed}: ${run.url}` : failed;
}

const ENDED: Record<Status, string> = {
  running: "is running",
  pass: "passed",
  fail: "failed",
  skipped: "was skipped",
  unknown: "ended",
};

type LookedUp = Map<string, Run | Error | undefined>;

export type Outcome = { said: string; level: "info" | "error"; failure?: string };

export class Watch {
  constructor(
    readonly run: Run,
    readonly branch: string,
  ) {}

  outcomeAmong(listed: Run[], lookedUp: LookedUp = new Map()): Outcome | undefined {
    const { branch } = this;
    const now = listed.find((run) => run.id === this.run.id) ?? lookedUp.get(this.run.id);
    const { name } = this.run;
    if (now instanceof Error) return { said: `Stopped watching ${name} on ${branch}: ${now.message}`, level: "info" };
    if (!now) return { said: `Stopped watching ${name}: it is no longer listed on ${branch}`, level: "info" };
    if (isRunning(now)) return undefined;
    const said = `Run ${now.name} ${ENDED[now.status]} on ${branch}`;
    return now.status === "fail"
      ? { said, level: "error", failure: failureReport(now, branch) }
      : { said, level: "info" };
  }
}

type Refreshed = { view: RunsView; outcomes: Outcome[] };

export class WatchedRuns {
  private held: Watch[] = [];

  constructor(private readonly pipeline: Pick<Pipeline, "runsOn" | "lookUp">) {}

  get any(): boolean {
    return this.held.length > 0;
  }

  includes(run: Run, branch: string): boolean {
    return this.held.some((watch) => watch.run.id === run.id && watch.branch === branch);
  }

  toggle(run: Run, branch: string): boolean {
    if (this.includes(run, branch)) {
      this.held = this.held.filter((watch) => watch.run.id !== run.id || watch.branch !== branch);
      return true;
    }
    if (!isRunning(run)) return false;
    this.held.push(new Watch(run, branch));
    return true;
  }

  async refresh(followed: string | undefined, signal: AbortSignal): Promise<Refreshed> {
    const view = await this.pipeline.runsOn(followed, signal);
    const elsewhere = this.branchesOtherThan(view.branch);
    const views = [view, ...(await Promise.all(elsewhere.map((branch) => this.pipeline.runsOn(branch, signal))))];
    const lookedUp = await this.lookUpRunsMissingFrom(views, signal);
    const outcomes = views.flatMap(({ branch, items }) => (items ? this.endThoseOver(branch, items, lookedUp) : []));
    return { view, outcomes };
  }

  private branchesOtherThan(branch: string): string[] {
    const others = this.held.map((watch) => watch.branch).filter((watched) => watched !== branch);
    return [...new Set(others)];
  }

  private async lookUpRunsMissingFrom(views: RunsView[], signal: AbortSignal): Promise<LookedUp> {
    const missing = views.flatMap(({ branch, items }) => (items ? this.missingFrom(branch, items) : []));
    const lookUp = (run: Run) => this.pipeline.lookUp(run, signal).catch((error: Error) => error);
    return new Map(await Promise.all(missing.map(async (run) => [run.id, await lookUp(run)] as const)));
  }

  private missingFrom(branch: string, listed: Run[]): Run[] {
    return this.held
      .filter((watch) => watch.branch === branch && !listed.some((run) => run.id === watch.run.id))
      .map((watch) => watch.run);
  }

  private endThoseOver(branch: string, listed: Run[], lookedUp: LookedUp): Outcome[] {
    const ended = this.held
      .filter((watch) => watch.branch === branch)
      .flatMap((watch) => {
        const outcome = watch.outcomeAmong(listed, lookedUp);
        return outcome ? [{ watch, outcome }] : [];
      });
    this.held = this.held.filter((watch) => !ended.some((over) => over.watch === watch));
    return ended.map((over) => over.outcome);
  }
}
