import type { FailureReports } from "./failure-reports.ts";
import type { Result, Runner } from "./runners.ts";
import type { RunnersFile } from "./runners-file.ts";
import { type RunnerStatus, TestRunner } from "./test-runner.ts";

type World = {
  run(runner: Runner, signal: AbortSignal): Promise<Result>;
  reports: FailureReports;
  redraw(): void;
  now(): number;
  file: Pick<RunnersFile, "save">;
};

export class TestRunners {
  private readonly stoppingAll = new AbortController();
  private list: TestRunner[] | undefined;

  constructor(
    definitions: Runner[] | undefined,
    private readonly world: World,
  ) {
    this.list = definitions?.map((definition) => new TestRunner(definition, world));
  }

  get all(): TestRunner[] | undefined {
    return this.list;
  }

  add(definition: Runner): string | undefined {
    const refusal = this.whyNot(definition);
    if (refusal) return refusal;
    this.become([...this.runners, new TestRunner(definition, this.world)]);
    return undefined;
  }

  change(runner: TestRunner, to: Runner): string | undefined {
    const refusal = this.whyNotWhileRunning(runner) ?? this.whyNot(to, runner);
    if (refusal) return refusal;
    this.become(this.runners.map((other) => (other === runner ? new TestRunner(to, this.world) : other)));
    return undefined;
  }

  remove(runner: TestRunner): string | undefined {
    const refusal = this.whyNotWhileRunning(runner);
    if (refusal) return refusal;
    this.become(this.runners.filter((other) => other !== runner));
    return undefined;
  }

  anyRunning(): boolean {
    return this.count("running") > 0;
  }

  count(status: RunnerStatus): number {
    return this.runners.filter((runner) => runner.status === status).length;
  }

  async run(runner: TestRunner): Promise<void> {
    if (runner.status === "running") return;
    const running = runner.run(this.stoppingAll.signal);
    this.world.redraw();
    const finished = await running;
    if (this.stoppingAll.signal.aborted) return;
    const failure = finished && runner.failureReport();
    if (failure) this.world.reports.report(failure);
    this.world.redraw();
  }

  async runAll(): Promise<void> {
    const waiting = this.runners.filter((runner) => runner.status !== "running");
    for (const runner of waiting) runner.queue();
    for (const runner of waiting) {
      if (this.stoppingAll.signal.aborted) return;
      if (runner.isQueued) await this.run(runner);
    }
  }

  stop(runner: TestRunner): void {
    runner.stop();
  }

  stopAll(): void {
    this.stoppingAll.abort();
  }

  private get runners(): TestRunner[] {
    return this.list ?? [];
  }

  private become(list: TestRunner[]): void {
    this.list = list;
    this.world.file.save(list.map((runner) => runner.definition));
    this.world.redraw();
  }

  private whyNotWhileRunning(runner: TestRunner): string | undefined {
    return runner.status === "running" ? `Stop ${runner.definition.name} first` : undefined;
  }

  private whyNot({ name, command }: Runner, replacing?: TestRunner): string | undefined {
    if (!name) return "A runner needs a name";
    if (command.length === 0) return "A runner needs a command";
    const taken = this.runners.some((other) => other.definition.name === name && other !== replacing);
    return taken ? `There is already a runner called ${name}` : undefined;
  }
}
