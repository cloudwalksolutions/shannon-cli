import { isRunning, type Run, type Status } from "./runs.ts";
import { describeRunFailure } from "./tell-agent.ts";

const ENDED: Record<Status, string> = {
  running: "is running",
  pass: "passed",
  fail: "failed",
  skipped: "was skipped",
  unknown: "ended",
};

export type Outcome = { said: string; level: "info" | "error"; failure?: string };

export class Watch {
  constructor(readonly run: Run) {}

  outcomeOn(branch: string, listed: Run[]): Outcome | undefined {
    const now = listed.find((run) => run.id === this.run.id);
    if (!now) return { said: `Stopped watching ${this.run.name}: it is no longer listed on ${branch}`, level: "info" };
    if (isRunning(now)) return undefined;
    const said = `Run ${now.name} ${ENDED[now.status]} on ${branch}`;
    return now.status === "fail"
      ? { said, level: "error", failure: describeRunFailure(now, branch) }
      : { said, level: "info" };
  }
}
