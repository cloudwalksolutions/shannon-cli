import type { FailureReports } from "./failure-reports.ts";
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
  private list: TestRunner[] | undefined;
  private draining?: Promise<void>;

  constructor(
    definitions: Runner[] | undefined,
    private readonly world: World,
  ) {
    this.list = definitions?.map((definition) => new TestRunner(definition, world));
  }

  get all(): TestRunner[] | undefined {
    return this.list;
  }

  reload(): string[] {
    const problems = this.reloadFromFile();
    this.world.redraw();
    return problems;
  }

  add(definition: Runner): string | undefined {
    this.reloadFromFile();
    const refusal = this.validateAdding(definition);
    if (refusal) return refusal;
    return this.become([...this.runners, new TestRunner(definition, this.world)]);
  }

  change({ name }: TestRunner, to: Runner): string | undefined {
    this.reloadFromFile();
    const runner = this.runners.find((held) => held.isNamed(name));
    if (!runner) return `${name} is no longer in the file`;
    const refusal = this.validateChange(runner, to);
    if (refusal) return refusal;
    return this.become(this.runners.map((other) => (other === runner ? new TestRunner(to, this.world) : other)));
  }

  remove({ name }: TestRunner): string | undefined {
    this.reloadFromFile();
    const runner = this.runners.find((held) => held.isNamed(name));
    const refusal = runner && this.validateNotRunning(runner);
    if (refusal) return refusal;
    return this.become(this.runners.filter((other) => other !== runner));
  }

  private reloadFromFile(): string[] {
    const { runners: written, problems } = this.world.file.load();
    if (!written || problems.length > 0) return problems;
    const held = this.runners;
    const findOrBuild = (definition: Runner) =>
      held.find((runner) => runner.runsAsWritten(definition)) ?? new TestRunner(definition, this.world);
    const taken = written.map(findOrBuild);
    this.list = [...taken, ...held.filter((runner) => runner.status === "running" && !taken.includes(runner))];
    return [];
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
    return this.list ?? [];
  }

  private become(list: TestRunner[]): string | undefined {
    const refused = this.world.file.save(list.map((runner) => runner.toDefinition()));
    if (refused) return refused;
    this.list = list;
    this.world.redraw();
    return undefined;
  }

  private validateNotRunning(runner: TestRunner): string | undefined {
    return runner.status === "running" ? `Stop ${runner.name} first` : undefined;
  }

  private validateAdding(definition: Runner): string | undefined {
    const others = this.runners.map((other) => other.toDefinition());
    return validateRunner(definition, others);
  }

  private validateChange(runner: TestRunner, to: Runner): string | undefined {
    const others = this.runners.filter((other) => other !== runner).map((other) => other.toDefinition());
    return this.validateNotRunning(runner) ?? validateRunner(to, others);
  }
}
