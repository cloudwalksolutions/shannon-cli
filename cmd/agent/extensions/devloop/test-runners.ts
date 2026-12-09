import type { FailureReports } from "./failure-reports.ts";
import { type Result, type Runner, validateRunner } from "./runners.ts";
import type { RunnersFile } from "./runners-file.ts";
import { syncWithDefinitions } from "./sync-with-definitions.ts";
import { type RunnerStatus, TestRunner } from "./test-runner.ts";

type World = {
  run(runner: Runner, signal: AbortSignal, onOutput: (soFar: string) => void): Promise<Result>;
  reports: FailureReports;
  redraw(): void;
  file: Pick<RunnersFile, "load" | "save">;
};

const isRunning = (runner: TestRunner) => runner.status === "running";

const refuseWhileRunning = (runner: TestRunner) => (isRunning(runner) ? `Stop ${runner.name} first` : undefined);

export class TestRunners {
  private readonly stoppingAll = new AbortController();
  private list: TestRunner[] | undefined;
  private draining?: Promise<void>;

  constructor(
    definitions: Runner[] | undefined,
    private readonly world: World,
  ) {
    this.list = definitions?.map((definition) => this.buildRunner(definition));
  }

  get all(): TestRunner[] | undefined {
    return this.list;
  }

  reload(): string[] {
    const problems = this.syncWithFile();
    this.world.redraw();
    return problems;
  }

  add(definition: Runner): string | undefined {
    this.syncWithFile();
    const refusal = validateRunner(definition, this.listDefinitions(this.runners));
    if (refusal) return refusal;
    return this.save([...this.runners, this.buildRunner(definition)]);
  }

  change({ name }: TestRunner, to: Runner): string | undefined {
    this.syncWithFile();
    const current = this.runners.find((runner) => runner.name === name);
    if (!current) return `${name} is no longer in the file`;
    const others = this.runners.filter((other) => other !== current);
    const refusal = refuseWhileRunning(current) ?? validateRunner(to, this.listDefinitions(others));
    if (refusal) return refusal;
    return this.save(this.runners.map((other) => (other === current ? this.buildRunner(to) : other)));
  }

  remove({ name }: TestRunner): string | undefined {
    this.syncWithFile();
    const current = this.runners.find((runner) => runner.name === name);
    const refusal = current && refuseWhileRunning(current);
    if (refusal) return refusal;
    return this.save(this.runners.filter((other) => other !== current));
  }

  private buildRunner(definition: Runner): TestRunner {
    return new TestRunner(definition, this.world.run);
  }

  private listDefinitions(runners: TestRunner[]): Runner[] {
    return runners.map((runner) => runner.toDefinition());
  }

  private syncWithFile(): string[] {
    const { held: definitions, problems } = this.world.file.load();
    if (!definitions || problems.length > 0) return problems;
    this.list = syncWithDefinitions(this.runners, definitions, (definition) => this.buildRunner(definition), isRunning);
    return [];
  }

  private save(runners: TestRunner[]): string | undefined {
    const refused = this.world.file.save(this.listDefinitions(runners));
    if (refused) return refused;
    this.list = runners;
    this.world.redraw();
    return undefined;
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
}
