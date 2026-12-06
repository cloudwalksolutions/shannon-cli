import type { FailureReports } from "./failure-reports.ts";
import type { Result, Runner } from "./runners.ts";
import { describeTestFailure } from "./tell-agent.ts";

export type RunnerState = { startedAt?: number; queued: boolean; last?: Result };

type World = {
  run(runner: Runner, signal: AbortSignal): Promise<Result>;
  reports: FailureReports;
  changed(): void;
  now(): number;
};

export class TestRunners {
  private readonly startedAt = new Map<string, number>();
  private readonly waiting = new Set<string>();
  private readonly results = new Map<string, Result>();
  private readonly stopping = new Map<string, AbortController>();
  private readonly stoppingAll = new AbortController();

  constructor(
    readonly all: Runner[] | undefined,
    private readonly world: World,
  ) {}

  stateOf(name: string): RunnerState {
    return { startedAt: this.startedAt.get(name), queued: this.waiting.has(name), last: this.results.get(name) };
  }

  anyRunning(): boolean {
    return this.startedAt.size > 0;
  }

  async run(runner: Runner): Promise<void> {
    const { name } = runner;
    if (this.startedAt.has(name)) return;
    const stopping = new AbortController();
    this.stopping.set(name, stopping);
    this.waiting.delete(name);
    this.startedAt.set(name, this.world.now());
    const result = await this.world.run(runner, AbortSignal.any([this.stoppingAll.signal, stopping.signal]));
    if (this.stoppingAll.signal.aborted) return;
    if (!stopping.signal.aborted) this.finished(runner, result);
    this.world.changed();
  }

  async runAll(): Promise<void> {
    const waiting = (this.all ?? []).filter(({ name }) => !this.startedAt.has(name));
    for (const { name } of waiting) this.waiting.add(name);
    for (const runner of waiting) {
      if (this.stoppingAll.signal.aborted) return;
      if (this.waiting.has(runner.name)) await this.run(runner);
    }
  }

  stop({ name }: Runner): void {
    this.stopping.get(name)?.abort();
    this.waiting.delete(name);
    this.startedAt.delete(name);
  }

  stopAll(): void {
    this.stoppingAll.abort();
  }

  private finished(runner: Runner, result: Result): void {
    this.startedAt.delete(runner.name);
    this.results.set(runner.name, result);
    if (result.status === "fail") this.world.reports.report(describeTestFailure(runner, result.output));
  }
}
