import { note, type Paint } from "./frame.ts";
import type { Result, Runner } from "./runners.ts";
import { badgeOf, CONFIRM, type Key, type Look, type Section } from "./section.ts";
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
  private readonly stopping = new Map<string, AbortController>();
  private askedToRun?: string;

  constructor(
    private readonly theme: Paint,
    private readonly host: TestsHost,
  ) {
    this.panel = new TestsPanel(theme, host.runners);
  }

  title(): string {
    return "Tests";
  }

  badge(): string {
    return badgeOf(this.panel.position(), this.host.tellAgent);
  }

  render(width: number, look: Look): string[] {
    const asking = this.askedToRun !== undefined && this.askedToRun === this.panel.chosen()?.name;
    if (!asking) return this.panel.render(width, look);
    const listed = this.panel.render(width, { ...look, rows: look.rows - 1 });
    return [...listed, note(this.theme, "Double click again to run", width)];
  }

  move(delta: number): boolean {
    return this.panel.move(delta);
  }

  chooseRow(row: number): void {
    this.panel.chooseRow(row);
  }

  toTop(): void {
    this.panel.toTop();
  }

  toBottom(): void {
    this.panel.toBottom();
  }

  actOnChosen(): void {
    const runner = this.panel.chosen();
    if (!runner) return;
    const asked = this.askedToRun === runner.name;
    this.askedToRun = undefined;
    if (this.panel.lastResult(runner.name)) this.showChosenOutput();
    else if (asked) void this.run(runner);
    else this.askedToRun = runner.name;
  }

  keys(): Key[] {
    return [
      { key: CONFIRM, hint: "run", act: () => this.runChosen() },
      { key: "o", hint: "output", act: () => this.showChosenOutput() },
      { key: "x", hint: "stop", act: () => this.stopChosen() },
      { key: "t", hint: "tell agent", act: () => this.host.tellAgent.flip() },
      { key: "a", hint: "run all", act: () => void this.runAll() },
    ];
  }

  busy(): boolean {
    return this.panel.anyRunning();
  }

  stop(): void {
    this.aborter.abort();
  }

  private showChosenOutput(): void {
    const runner = this.panel.chosen();
    const last = runner && this.panel.lastResult(runner.name);
    if (last) this.host.showOutput(`${runner.name} output`, last.output);
  }

  private runChosen(): void {
    const runner = this.panel.chosen();
    if (runner) void this.run(runner);
  }

  private stopChosen(): void {
    const runner = this.panel.chosen();
    if (!runner) return;
    this.stopping.get(runner.name)?.abort();
    this.panel.stopped(runner.name);
  }

  private async runAll(): Promise<void> {
    const waiting = (this.host.runners ?? []).filter((runner) => !this.panel.isRunning(runner.name));
    this.panel.queued(waiting.map((runner) => runner.name));
    for (const runner of waiting) {
      if (this.aborter.signal.aborted) return;
      if (this.panel.isQueued(runner.name)) await this.run(runner);
    }
  }

  private async run(runner: Runner): Promise<void> {
    const { name } = runner;
    if (this.panel.isRunning(name)) return;
    const stopping = new AbortController();
    this.stopping.set(name, stopping);
    this.panel.started(name);
    const result = await this.host.runTest(runner, AbortSignal.any([this.aborter.signal, stopping.signal]));
    if (this.aborter.signal.aborted) return;
    if (!stopping.signal.aborted) this.finished(runner, result);
    this.host.changed();
  }

  private finished(runner: Runner, result: Result): void {
    this.panel.finished(runner.name, result);
    if (result.status === "fail" && this.host.tellAgent.isOn())
      this.host.tell(describeTestFailure(runner, result.output));
  }
}
