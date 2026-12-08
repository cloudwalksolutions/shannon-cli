import { isRunning, type Run, type Status } from "./runs.ts";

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

export type LookedUp = Map<string, Run | Error | undefined>;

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

export class Watches {
  private held: Watch[] = [];

  get any(): boolean {
    return this.held.length > 0;
  }

  branchesOtherThan(branch: string): string[] {
    const others = this.held.map((watch) => watch.branch).filter((watched) => watched !== branch);
    return [...new Set(others)];
  }

  includes(run: Run, branch: string): boolean {
    return this.held.some((watch) => watch.run.id === run.id && watch.branch === branch);
  }

  start(run: Run, branch: string): void {
    this.held.push(new Watch(run, branch));
  }

  stop(run: Run, branch: string): void {
    this.held = this.held.filter((watch) => watch.run.id !== run.id || watch.branch !== branch);
  }

  missingFrom(branch: string, listed: Run[]): Run[] {
    return this.held
      .filter((watch) => watch.branch === branch && !listed.some((run) => run.id === watch.run.id))
      .map((watch) => watch.run);
  }

  endThoseOver(branch: string, listed: Run[], lookedUp: LookedUp): Outcome[] {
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
