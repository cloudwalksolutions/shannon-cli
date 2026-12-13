import type { AgentReports } from "./agent-reports.ts";
import type { Prompts } from "./ask.ts";
import type { Paint } from "./frame.ts";
import { drawStatusIcon } from "./icons.ts";
import { type ShowOutput, streamOutput } from "./output.ts";
import {
  askForNewName,
  buildTellKeys,
  CONFIRM,
  formatCommandHint,
  type Key,
  type Look,
  type Panel,
  RowsPanel,
  TELL_KEYS,
} from "./panel.ts";
import { RunnerRows } from "./runner-rows.ts";
import { buildRunner, type RunnerDefinition } from "./runners.ts";
import type { TestRunner } from "./test-runner.ts";
import type { TestRunners } from "./test-runners.ts";
import { quoteCommand } from "./typed-command.ts";

export const TESTS_KEYS = {
  run: CONFIRM,
  output: "f",
  stop: "x",
  ...TELL_KEYS,
  runAll: "a",
  add: "n",
  edit: "e",
  remove: "d",
  rename: "shift+r",
} as const;

export type TestsHost = {
  runners: Pick<
    TestRunners,
    "all" | "count" | "run" | "runAll" | "add" | "change" | "remove" | "isAnyRunning" | "stopAll"
  >;
  reports: AgentReports;
  showOutput: ShowOutput;
  prompts: Prompts;
};

export class TestsPanel extends RowsPanel<TestRunner, RunnerRows> implements Panel {
  readonly name = "tests";
  private pendingRunName?: string;

  constructor(
    theme: Paint,
    private readonly host: TestsHost,
  ) {
    super(theme, new RunnerRows(theme, host.runners));
  }

  title(): string {
    return "Tests";
  }

  render(width: number, look: Look): string[] {
    const chosen = this.rows.chosen();
    const isPending = this.pendingRunName !== undefined && this.pendingRunName === chosen?.name;
    const hint = isPending ? "Double click again to run" : formatCommandHint(look, chosen);
    const isTelling = (runner: TestRunner) => this.host.reports.isAutoTelling(runner.name);
    return this.rows.render(width, { ...look, hint, isTelling });
  }

  summary(): string | undefined {
    const { runners } = this.host;
    if (!runners.all) return undefined;
    const running = runners.count("running");
    if (running > 0) return `Tests ${drawStatusIcon(this.theme, "running", 0)} ${running} running`;
    const counts = (["pass", "fail"] as const)
      .filter((status) => runners.count(status) > 0)
      .map((status) => `${runners.count(status)}${drawStatusIcon(this.theme, status, 0)}`);
    return `Tests ${counts.join(" ") || drawStatusIcon(this.theme, "idle", 0)}`;
  }

  private showChosenOutput(): void {
    const runner = this.rows.chosen();
    const { showOutput, reports } = this.host;
    if (runner) streamOutput(showOutput, runner, reports);
  }

  private async removeIfConfirmed(runner: TestRunner): Promise<void> {
    if (!(await this.host.prompts.confirm(`Remove the runner ${runner.name}?`))) return;
    this.rows.setNote(this.host.runners.remove(runner));
  }

  handleDoubleClick(): void {
    const runner = this.rows.chosen();
    if (!runner) return;
    const wasPending = this.pendingRunName === runner.name;
    this.pendingRunName = undefined;
    if (runner.readOutput() !== undefined) this.showChosenOutput();
    else if (wasPending) void this.host.runners.run(runner);
    else {
      this.pendingRunName = runner.name;
      this.rows.setNote(undefined);
    }
  }

  keys(): Key[] {
    const { runners, reports } = this.host;
    return [
      { key: TESTS_KEYS.run, hint: "run", act: this.actOnChosen((runner) => runners.run(runner)) },
      { key: TESTS_KEYS.output, hint: "output", act: () => this.showChosenOutput() },
      { key: TESTS_KEYS.stop, hint: "stop", act: this.actOnChosen((runner) => runner.stop()) },
      ...buildTellKeys({
        tell: this.actOnChosen((runner) => reports.tellAgent(runner.buildReport())),
        toggle: this.actOnChosen((runner) => reports.toggleAutoTell(runner.name)),
      }),
      { key: TESTS_KEYS.runAll, hint: "run all", act: () => void runners.runAll() },
      { key: TESTS_KEYS.add, hint: "new", act: () => void this.addRunner() },
      {
        key: TESTS_KEYS.edit,
        hint: "edit",
        act: this.actOnChosen((runner) => this.editRunner(runner)),
      },
      {
        key: TESTS_KEYS.remove,
        hint: "delete",
        act: this.actOnChosen((runner) => this.removeIfConfirmed(runner)),
      },
      {
        key: TESTS_KEYS.rename,
        hint: "rename",
        act: this.actOnChosen((runner) => this.renameRunner(runner)),
      },
    ];
  }

  private async renameRunner(runner: TestRunner): Promise<void> {
    const name = await askForNewName(this.host.prompts, runner.name);
    if (name)
      this.rows.setNote(this.host.runners.change(runner, { ...runner.toDefinition(), name }));
  }

  private async addRunner(): Promise<void> {
    const definition = await this.promptForRunner();
    if (definition) this.rows.setNote(this.host.runners.add(definition));
  }

  private async editRunner(runner: TestRunner): Promise<void> {
    const definition = await this.promptForRunner(runner.toDefinition());
    if (definition) this.rows.setNote(this.host.runners.change(runner, definition));
  }

  private async promptForRunner(current?: RunnerDefinition): Promise<RunnerDefinition | undefined> {
    const { prompts } = this.host;
    const name = await prompts.askText("Runner's name", current?.name);
    if (name === undefined) return undefined;
    const command = await prompts.askText(
      `Command that ${name} runs`,
      current && quoteCommand(current.command),
    );
    if (command === undefined) return undefined;
    const folder = await prompts.askText(
      "Folder to run it in (empty for the project's)",
      current?.cwd,
    );
    if (folder === undefined) return undefined;
    const built = buildRunner(name, command, folder);
    if (typeof built !== "string") return built;
    this.rows.setNote(built);
    return undefined;
  }

  isBusy(): boolean {
    return this.host.runners.isAnyRunning();
  }

  close(): void {
    this.host.runners.stopAll();
  }
}
