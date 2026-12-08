import type { Ask } from "./ask.ts";
import type { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import type { Output } from "./output.ts";
import { CONFIRM, type Key, type Look, type Panel, writeBadge } from "./panel.ts";
import { RunnerRows } from "./runner-rows.ts";
import { buildRunner, type Runner } from "./runners.ts";
import type { TestRunners } from "./test-runners.ts";
import { visibleText } from "./text.ts";
import { quoteCommand } from "./typed-command.ts";

export const TESTS_KEYS = {
  run: CONFIRM,
  output: "o",
  stop: "x",
  tellAgent: "t",
  runAll: "a",
  add: "n",
  edit: "e",
  remove: "d",
} as const;

export type TestsHost = {
  runners: Pick<
    TestRunners,
    "all" | "count" | "run" | "runAll" | "add" | "change" | "remove" | "isAnyRunning" | "stopAll"
  >;
  reports: FailureReports;
  showOutput(title: string, text: string, onClose: () => void): Output;
  ask: Ask;
};

export class TestsPanel implements Panel {
  private readonly rows: RunnerRows;
  private askedToRun?: string;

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
    return writeBadge(this.rows.position(), this.host.reports);
  }

  summary(): string | undefined {
    const { runners } = this.host;
    if (!runners.all) return undefined;
    const running = runners.count("running");
    if (running > 0) return `Tests ${statusIcon(this.theme, "running", 0)} ${running} running`;
    const counted = (["pass", "fail"] as const)
      .filter((status) => runners.count(status) > 0)
      .map((status) => `${runners.count(status)}${statusIcon(this.theme, status, 0)}`);
    return `Tests ${counted.join(" ") || statusIcon(this.theme, "idle", 0)}`;
  }

  render(width: number, look: Look): string[] {
    const chosen = this.rows.chosen();
    const asking = this.askedToRun !== undefined && this.askedToRun === chosen?.name;
    const wouldRun = look.focused && chosen ? visibleText(chosen.quoteCommand()).trim() : undefined;
    return this.rows.render(width, { ...look, hint: asking ? "Double click again to run" : wouldRun });
  }

  move(delta: number): boolean {
    return this.rows.move(delta);
  }

  chooseRow(row: number): boolean {
    return this.rows.chooseRow(row);
  }

  toTop(): void {
    this.rows.toTop();
  }

  toBottom(): void {
    this.rows.toBottom();
  }

  doubleClicked(): void {
    const runner = this.rows.chosen();
    if (!runner) return;
    const asked = this.askedToRun === runner.name;
    this.askedToRun = undefined;
    if (runner.lastOutput() !== undefined) this.showChosenOutput();
    else if (asked) void this.host.runners.run(runner);
    else {
      this.askedToRun = runner.name;
      this.rows.say(undefined);
    }
  }

  keys(): Key[] {
    return [
      { key: TESTS_KEYS.run, hint: "run", act: () => this.runChosen() },
      { key: TESTS_KEYS.output, hint: "output", act: () => this.showChosenOutput() },
      { key: TESTS_KEYS.stop, hint: "stop", act: () => this.stopChosen() },
      { key: TESTS_KEYS.tellAgent, hint: "tell agent", act: () => this.host.reports.flip() },
      { key: TESTS_KEYS.runAll, hint: "run all", act: () => void this.host.runners.runAll() },
      { key: TESTS_KEYS.add, hint: "new", act: () => void this.addRunner() },
      { key: TESTS_KEYS.edit, hint: "edit", act: () => void this.editChosen() },
      { key: TESTS_KEYS.remove, hint: "delete", act: () => void this.removeChosen() },
    ];
  }

  private async removeChosen(): Promise<void> {
    const runner = this.rows.chosen();
    if (!runner || !(await this.host.ask.whether(`Remove the runner ${runner.name}?`))) return;
    this.rows.say(this.host.runners.remove(runner));
  }

  private async addRunner(): Promise<void> {
    const typed = await this.askForARunner();
    if (typed) this.rows.say(this.host.runners.add(typed));
  }

  private async editChosen(): Promise<void> {
    const runner = this.rows.chosen();
    const typed = runner && (await this.askForARunner(runner.toDefinition()));
    if (typed) this.rows.say(this.host.runners.change(runner, typed));
  }

  private async askForARunner(now?: Runner): Promise<Runner | undefined> {
    const { ask } = this.host;
    const name = await ask.for("Runner's name", now?.name);
    if (name === undefined) return undefined;
    const command = await ask.for(`Command that ${name} runs`, now && quoteCommand(now.command));
    if (command === undefined) return undefined;
    const folder = await ask.for("Folder to run it in (empty for the project's)", now?.cwd);
    if (folder === undefined) return undefined;
    const built = buildRunner(name, command, folder);
    if (typeof built !== "string") return built;
    this.rows.say(built);
    return undefined;
  }

  busy(): boolean {
    return this.host.runners.isAnyRunning();
  }

  stop(): void {
    this.host.runners.stopAll();
  }

  private showChosenOutput(): void {
    const runner = this.rows.chosen();
    const output = runner?.lastOutput();
    if (!runner || output === undefined) return;
    const shown = this.host.showOutput(`${runner.name} output`, output, () => stopWatching());
    const stopWatching = runner.watchOutput((soFar) => shown.setText(soFar));
  }

  private runChosen(): void {
    const runner = this.rows.chosen();
    if (runner) void this.host.runners.run(runner);
  }

  private stopChosen(): void {
    const runner = this.rows.chosen();
    runner?.stop();
  }
}
