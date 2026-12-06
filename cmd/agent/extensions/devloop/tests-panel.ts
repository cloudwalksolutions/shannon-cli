import type { Ask } from "./ask.ts";
import type { FailureReports } from "./failure-reports.ts";
import { note, type Paint } from "./frame.ts";
import { badgeOf, CONFIRM, type Key, type Look, type Panel } from "./panel.ts";
import { RunnerRows } from "./runner-rows.ts";
import { runnerTyped } from "./runners.ts";
import type { TestRunners } from "./test-runners.ts";

export type TestsHost = {
  runners: TestRunners;
  reports: FailureReports;
  showOutput(title: string, text: string): void;
  ask: Ask;
};

export class TestsPanel implements Panel {
  private readonly rows: RunnerRows;
  private askedToRun?: string;
  private refusal?: string;

  constructor(
    private readonly theme: Paint,
    private readonly host: TestsHost,
  ) {
    this.rows = new RunnerRows(theme, host.runners);
  }

  title(): string {
    return "Tests";
  }

  badge(): string {
    return badgeOf(this.rows.position(), this.host.reports);
  }

  render(width: number, look: Look): string[] {
    const asking = this.askedToRun !== undefined && this.askedToRun === this.rows.chosen()?.name;
    const said = asking ? "Double click again to run" : this.refusal;
    if (!said) return this.rows.render(width, look);
    const listed = this.rows.render(width, { ...look, rows: look.rows - 1 });
    return [...listed, note(this.theme, said, width)];
  }

  move(delta: number): boolean {
    this.refusal = undefined;
    return this.rows.move(delta);
  }

  chooseRow(row: number): void {
    this.rows.chooseRow(row);
  }

  toTop(): void {
    this.rows.toTop();
  }

  toBottom(): void {
    this.rows.toBottom();
  }

  actOnChosen(): void {
    const runner = this.rows.chosen();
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
      { key: "n", hint: "new", act: () => void this.addRunner() },
    ];
  }

  private async addRunner(): Promise<void> {
    const { ask, runners } = this.host;
    const name = await ask.for("New runner's name");
    const command = name === undefined ? undefined : await ask.for(`Command that ${name} runs`);
    const folder = command === undefined ? undefined : await ask.for("Folder to run it in (empty for the project's)");
    if (name === undefined || command === undefined || folder === undefined) return;
    this.refusal = runners.add(runnerTyped(name, command, folder));
  }

  busy(): boolean {
    return this.host.runners.anyRunning();
  }

  stop(): void {
    this.host.runners.stopAll();
  }

  private showChosenOutput(): void {
    const runner = this.rows.chosen();
    const last = runner && this.host.runners.stateOf(runner.name).last;
    if (last) this.host.showOutput(`${runner.name} output`, last.output);
  }

  private runChosen(): void {
    const runner = this.rows.chosen();
    if (runner) void this.host.runners.run(runner);
  }

  private stopChosen(): void {
    const runner = this.rows.chosen();
    if (runner) this.host.runners.stop(runner);
  }
}
