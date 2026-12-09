import type { FailureReports } from "./failure-reports.ts";
import { KeptList } from "./kept-list.ts";
import { type Result, type Runner, validateRunner } from "./runners.ts";
import type { RunnersFile } from "./runners-file.ts";
import { type RunnerStatus, TestRunner } from "./test-runner.ts";

type World = {
  run(runner: Runner, signal: AbortSignal, onOutput: (soFar: string) => void): Promise<Result>;
  reports: FailureReports;
  redraw(): void;
  file: Pick<RunnersFile, "load" | "save">;
};

export class TestRunners {
  private readonly stoppingAll = new AbortController();
  private readonly kept: KeptList<TestRunner, Runner, Runner[]>;
  private draining?: Promise<void>;

  constructor(
    definitions: Runner[] | undefined,
    private readonly world: World,
  ) {
    this.kept = new KeptList(definitions, {
      file: world.file,
      list: (written) => written,
      write: (runners) => runners.map((runner) => runner.toDefinition()),
      build: (definition) => new TestRunner(definition, world.run),
      isAsWritten: (runner, definition) => runner.isAsWritten(definition),
      findUp: (runner) => (runner.status === "running" ? runner : undefined),
      validate: (definition, others) =>
        validateRunner(
          definition,
          others.map((other) => other.toDefinition()),
        ),
      redraw: world.redraw,
    });
  }

  get all(): TestRunner[] | undefined {
    return this.kept.all;
  }

  reload(): string[] {
    return this.kept.reload();
  }

  add(definition: Runner): string | undefined {
    return this.kept.add(definition);
  }

  change(runner: TestRunner, to: Runner): string | undefined {
    return this.kept.change(runner, to);
  }

  remove(runner: TestRunner): string | undefined {
    return this.kept.remove(runner);
  }

  isAnyRunning(): boolean {
    return this.count("running") > 0;
  }

  count(status: RunnerStatus): number {
    return this.runners.filter((runner) => runner.status === status).length;
  }

  async run(runner: TestRunner): Promise<void> {
    if (runner.isBusy) return;
    const running = runner.run(this.stoppingAll.signal);
    this.world.redraw();
    const result = await running;
    if (this.stoppingAll.signal.aborted) return;
    const failure = result && runner.failureReport();
    if (failure) this.world.reports.report(failure);
    this.world.redraw();
  }

  async runAll(): Promise<void> {
    for (const runner of this.runners) if (!runner.isBusy) runner.queue();
    this.draining ??= this.runTheQueued().finally(() => {
      this.draining = undefined;
    });
    await this.draining;
  }

  private async runTheQueued(): Promise<void> {
    for (let next = this.nextQueued(); next; next = this.nextQueued()) {
      if (this.stoppingAll.signal.aborted) return;
      await this.run(next);
    }
  }

  private nextQueued(): TestRunner | undefined {
    return this.runners.find((runner) => runner.isQueued);
  }

  stopAll(): void {
    this.stoppingAll.abort();
  }

  private get runners(): TestRunner[] {
    return this.kept.all ?? [];
  }
}
