import type { AgentReports } from "./agent-reports.ts";
import { type RunnerDefinition, type RunResult, validateRunner } from "./runners.ts";
import type { RunnersFile } from "./runners-file.ts";
import { syncWithDefinitions } from "./sync-with-definitions.ts";
import { type RunnerStatus, TestRunner } from "./test-runner.ts";

type World = {
  run(
    runner: RunnerDefinition,
    signal: AbortSignal,
    onOutput: (output: string) => void,
  ): Promise<RunResult>;
  reports: AgentReports;
  redraw(): void;
  file: Pick<RunnersFile, "load" | "save">;
};

const isRunning = (runner: TestRunner) => runner.status === "running";

const validateStopped = (runner: TestRunner) =>
  isRunning(runner) ? `Stop ${runner.name} first` : undefined;

export class TestRunners {
  private readonly stopAllController = new AbortController();
  private list: TestRunner[] | undefined;
  private queueRun?: Promise<void>;

  constructor(
    definitions: RunnerDefinition[] | undefined,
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

  add(definition: RunnerDefinition): string | undefined {
    this.syncWithFile();
    const refusal = validateRunner(definition, this.listDefinitions(this.runners));
    if (refusal) return refusal;
    return this.save([...this.runners, this.buildRunner(definition)]);
  }

  change({ name }: TestRunner, definition: RunnerDefinition): string | undefined {
    this.syncWithFile();
    const current = this.runners.find((runner) => runner.name === name);
    if (!current) return `${name} is no longer in the file`;
    const others = this.runners.filter((other) => other !== current);
    const refusal =
      validateStopped(current) ?? validateRunner(definition, this.listDefinitions(others));
    if (refusal) return refusal;
    return this.save(
      this.runners.map((other) => (other === current ? this.buildRunner(definition) : other)),
    );
  }

  remove({ name }: TestRunner): string | undefined {
    this.syncWithFile();
    const current = this.runners.find((runner) => runner.name === name);
    const refusal = current && validateStopped(current);
    if (refusal) return refusal;
    return this.save(this.runners.filter((other) => other !== current));
  }

  private buildRunner(definition: RunnerDefinition): TestRunner {
    return new TestRunner(definition, this.world.run);
  }

  private listDefinitions(runners: TestRunner[]): RunnerDefinition[] {
    return runners.map((runner) => runner.toDefinition());
  }

  private syncWithFile(): string[] {
    const { definitions, problems } = this.world.file.load();
    if (!definitions || problems.length > 0) return problems;
    this.list = syncWithDefinitions(
      this.runners,
      definitions,
      (definition) => this.buildRunner(definition),
      isRunning,
    );
    return [];
  }

  private save(runners: TestRunner[]): string | undefined {
    const saveError = this.world.file.save(this.listDefinitions(runners));
    if (saveError) return saveError;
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
    const running = runner.run(this.stopAllController.signal);
    this.world.redraw();
    const result = await running;
    if (this.stopAllController.signal.aborted) return;
    if (result)
      this.world.reports.reportFinish(runner.name, runner.buildReport(), runner.findFailure());
    this.world.redraw();
  }

  async runForAgent(runner: TestRunner): Promise<void> {
    const running = runner.run(this.stopAllController.signal);
    this.world.redraw();
    await running;
    this.world.redraw();
  }

  async runAll(): Promise<void> {
    for (const runner of this.runners) if (!runner.isBusy) runner.queue();
    this.queueRun ??= this.runQueued().finally(() => {
      this.queueRun = undefined;
    });
    await this.queueRun;
  }

  private async runQueued(): Promise<void> {
    for (let next = this.findNextQueued(); next; next = this.findNextQueued()) {
      if (this.stopAllController.signal.aborted) return;
      await this.run(next);
    }
  }

  private findNextQueued(): TestRunner | undefined {
    return this.runners.find((runner) => runner.isQueued);
  }

  stopAll(): void {
    this.stopAllController.abort();
  }

  private get runners(): TestRunner[] {
    return this.list ?? [];
  }
}
