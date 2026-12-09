import type { Ask } from "./ask.ts";
import type { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { type ShowOutput, streamOutput } from "./output.ts";
import { CONFIRM, formatCommandHint, type Key, type Look, type Panel, RowsPanel, writeBadge } from "./panel.ts";
import { RunnerRows } from "./runner-rows.ts";
import { buildRunner, type Runner } from "./runners.ts";
import type { TestRunner } from "./test-runner.ts";
import type { TestRunners } from "./test-runners.ts";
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
  showOutput: ShowOutput;
  ask: Ask;
};

export class TestsPanel extends RowsPanel<TestRunner, RunnerRows> implements Panel {
  private askedToRun?: string;

  constructor(
    theme: Paint,
    private readonly host: TestsHost,
  ) {
    super(theme, new RunnerRows(theme, host.runners));
  }

  title(): string {
    return "Tests";
  }

  badge(): string {
    return writeBadge(this.rows.position(), this.host.reports);
  }

  render(width: number, look: Look): string[] {
    const chosen = this.rows.chosen();
    const asking = this.askedToRun !== undefined && this.askedToRun === chosen?.name;
    const hint = asking ? "Double click again to run" : formatCommandHint(look, chosen);
    return this.rows.render(width, { ...look, hint });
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

  private showChosenOutput(): void {
    const runner = this.rows.chosen();
    if (runner) streamOutput(this.host.showOutput, runner);
  }

  private async removeIfConfirmed(runner: TestRunner): Promise<void> {
    if (!(await this.host.ask.whether(`Remove the runner ${runner.name}?`))) return;
    this.rows.say(this.host.runners.remove(runner));
  }

  doubleClicked(): void {
    const runner = this.rows.chosen();
    if (!runner) return;
    const asked = this.askedToRun === runner.name;
    this.askedToRun = undefined;
    if (runner.readOutput() !== undefined) this.showChosenOutput();
    else if (asked) void this.host.runners.run(runner);
    else {
      this.askedToRun = runner.name;
      this.rows.say(undefined);
    }
  }

  keys(): Key[] {
    const { runners, reports } = this.host;
    const remove = (runner: TestRunner) => this.removeIfConfirmed(runner);
    return [
      { key: TESTS_KEYS.run, hint: "run", act: this.actOnChosen((runner) => runners.run(runner)) },
      { key: TESTS_KEYS.output, hint: "output", act: () => this.showChosenOutput() },
      { key: TESTS_KEYS.stop, hint: "stop", act: this.actOnChosen((runner) => runner.stop()) },
      { key: TESTS_KEYS.tellAgent, hint: "tell agent", act: () => reports.flip() },
      { key: TESTS_KEYS.runAll, hint: "run all", act: () => void runners.runAll() },
      { key: TESTS_KEYS.add, hint: "new", act: () => void this.addRunner() },
      { key: TESTS_KEYS.edit, hint: "edit", act: this.actOnChosen((runner) => this.editRunner(runner)) },
      { key: TESTS_KEYS.remove, hint: "delete", act: this.actOnChosen(remove) },
    ];
  }

  private async addRunner(): Promise<void> {
    const typed = await this.askForARunner();
    if (typed) this.rows.say(this.host.runners.add(typed));
  }

  private async editRunner(runner: TestRunner): Promise<void> {
    const typed = await this.askForARunner(runner.toDefinition());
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
}
