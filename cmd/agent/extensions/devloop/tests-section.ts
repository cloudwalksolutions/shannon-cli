import type { Paint } from "./frame.ts";
import type { Result, Runner } from "./runners.ts";
import { CONFIRM, type Key, type Look, type Section } from "./section.ts";
import { describeTestFailure } from "./tell-agent.ts";
import { TestsPanel } from "./tests-panel.ts";
import type { Toggle } from "./toggle.ts";

export type TestsHost = {
  runTest(runner: Runner, signal: AbortSignal): Promise<Result>;
  tell(message: string): void;
  showOutput(title: string, text: string): void;
  runners?: Runner[];
  tellAgent: Toggle;
  changed(): void;
};

export class TestsSection implements Section {
  private readonly panel: TestsPanel;
  private readonly aborter = new AbortController();

  constructor(
    theme: Paint,
    private readonly host: TestsHost,
  ) {
    this.panel = new TestsPanel(theme, host.runners);
  }

  title(): string {
    return this.host.tellAgent.isOn() ? "Tests · tell agent" : "Tests";
  }

  render(width: number, look: Look): string[] {
    return this.panel.render(width, look);
  }

  move(delta: number): void {
    this.panel.move(delta);
  }

  keys(): Key[] {
    return [
      { key: CONFIRM, act: () => this.showOrRunChosen() },
      { key: "r", act: () => this.runChosen() },
      { key: "t", act: () => this.host.tellAgent.flip() },
      { key: "a", act: () => void this.runAll() },
    ];
  }

  busy(): boolean {
    return this.panel.anyRunning();
  }

  stop(): void {
    this.aborter.abort();
  }

  private showOrRunChosen(): void {
    const runner = this.panel.chosen();
    if (!runner) return;
    const last = this.panel.lastResult(runner.name);
    if (last?.status === "fail") this.host.showOutput(`${runner.name} output`, last.output);
    else void this.run(runner);
  }

  private runChosen(): void {
    const runner = this.panel.chosen();
    if (runner) void this.run(runner);
  }

  private async runAll(): Promise<void> {
    for (const runner of this.host.runners ?? []) {
      if (this.aborter.signal.aborted) return;
      await this.run(runner);
    }
  }

  private async run(runner: Runner): Promise<void> {
    if (this.panel.isRunning(runner.name)) return;
    this.panel.started(runner.name);
    const result = await this.host.runTest(runner, this.aborter.signal);
    if (this.aborter.signal.aborted) return;
    this.panel.finished(runner.name, result);
    if (result.status === "fail" && this.host.tellAgent.isOn())
      this.host.tell(describeTestFailure(runner, result.output));
    this.host.changed();
  }
}
