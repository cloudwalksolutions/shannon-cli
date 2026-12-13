import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { Job, type JobStatus } from "./job.ts";
import type { RunResult } from "./runners.ts";

export type RunnerStatus = JobStatus;

export const FailureSchema = Type.Object({
  name: Type.String(),
  command: Type.Array(Type.String()),
  report: Type.String(),
  isExpected: Type.Boolean(),
});

export type Failure = Static<typeof FailureSchema>;

export function parseFailure(announced: unknown): Failure | undefined {
  return Value.Check(FailureSchema, announced) ? announced : undefined;
}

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

  findFailure(expectedFailure?: string): Failure | undefined {
    if (this.status !== "fail") return undefined;
    const expected = expectedFailure?.trim();
    const isExpected = !!expected && (this.readOutput() ?? "").includes(expected);
    return {
      name: this.name,
      command: this.toDefinition().command,
      report: this.buildReport(),
      isExpected,
    };
  }
}
