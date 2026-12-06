import type { FailureReports } from "./failure-reports.ts";
import { note, type Paint } from "./frame.ts";
import { badgeOf, CONFIRM, type Key, type Look, type Section } from "./section.ts";
import type { TestRunners } from "./test-runners.ts";
import { TestsPanel } from "./tests-panel.ts";

export type TestsHost = {
  runners: TestRunners;
  reports: FailureReports;
  showOutput(title: string, text: string): void;
};

export class TestsSection implements Section {
  private readonly panel: TestsPanel;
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
    return badgeOf(this.panel.position(), this.host.reports);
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
    if (this.host.runners.stateOf(runner.name).last) this.showChosenOutput();
    else if (asked) void this.host.runners.run(runner);
    else this.askedToRun = runner.name;
  }

  keys(): Key[] {
    return [
      { key: CONFIRM, hint: "run", act: () => this.runChosen() },
      { key: "o", hint: "output", act: () => this.showChosenOutput() },
      { key: "x", hint: "stop", act: () => this.stopChosen() },
      { key: "t", hint: "tell agent", act: () => this.host.reports.flip() },
      { key: "a", hint: "run all", act: () => void this.host.runners.runAll() },
    ];
  }

  busy(): boolean {
    return this.host.runners.anyRunning();
  }

  stop(): void {
    this.host.runners.stopAll();
  }

  private showChosenOutput(): void {
    const runner = this.panel.chosen();
    const last = runner && this.host.runners.stateOf(runner.name).last;
    if (last) this.host.showOutput(`${runner.name} output`, last.output);
  }

  private runChosen(): void {
    const runner = this.panel.chosen();
    if (runner) void this.host.runners.run(runner);
  }

  private stopChosen(): void {
    const runner = this.panel.chosen();
    if (runner) this.host.runners.stop(runner);
  }
}
