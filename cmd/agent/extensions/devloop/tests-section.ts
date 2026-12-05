import { matchesKey } from "@earendil-works/pi-tui";
import type { Paint } from "./frame.ts";
import type { Result, Runner } from "./runners.ts";
import type { Look, Section } from "./section.ts";
import { describeTestFailure } from "./tell-agent.ts";
import { TestsPanel } from "./tests-panel.ts";

export type TestsHost = {
  runTest(runner: Runner, signal: AbortSignal): Promise<Result>;
  tell(message: string): void;
  showOutput(title: string, text: string): void;
  runners?: Runner[];
  tellAgent: boolean;
  onTellAgent(tellAgent: boolean): void;
  changed(): void;
};

export class TestsSection implements Section {
  private readonly panel: TestsPanel;
  private readonly aborter = new AbortController();
  private tellAgent: boolean;

  constructor(
    theme: Paint,
    private readonly host: TestsHost,
  ) {
    this.panel = new TestsPanel(theme, host.runners);
    this.tellAgent = host.tellAgent;
  }

  title(): string {
    return this.tellAgent ? "Tests · tell agent" : "Tests";
  }

  render(width: number, look: Look): string[] {
    return this.panel.render(width, look);
  }

  move(delta: number): void {
    this.panel.move(delta);
  }

  confirm(): void {
    const runner = this.panel.chosen();
    if (!runner) return;
    const last = this.panel.lastResult(runner.name);
    if (last?.status === "fail") this.host.showOutput(`${runner.name} output`, last.output);
    else void this.run(runner);
  }

  handleKey(data: string): boolean {
    if (matchesKey(data, "r")) this.runChosen();
    else if (matchesKey(data, "t")) this.toggleTellAgent();
    else if (matchesKey(data, "a")) void this.runAll();
    else return false;
    return true;
  }

  busy(): boolean {
    return this.panel.anyRunning();
  }

  stop(): void {
    this.aborter.abort();
  }

  private toggleTellAgent(): void {
    this.tellAgent = !this.tellAgent;
    this.host.onTellAgent(this.tellAgent);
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
    if (result.status === "fail" && this.tellAgent) this.host.tell(describeTestFailure(runner, result.output));
    this.host.changed();
  }
}
