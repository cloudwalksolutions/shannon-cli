import { Job, type JobStatus } from "./job.ts";
import type { RunResult } from "./runners.ts";

export type RunnerStatus = JobStatus;

export class TestRunner extends Job {
  protected readonly label = "Test runner";
  private queued = false;

  queue(): void {
    this.queued = true;
  }

  get isQueued(): boolean {
    return this.queued;
  }

  async run(stopAllSignal?: AbortSignal): Promise<RunResult | undefined> {
    if (!this.isBusy) this.queued = false;
    return super.run(stopAllSignal);
  }

  stop(): void {
    this.queued = false;
    super.stop();
  }
}
