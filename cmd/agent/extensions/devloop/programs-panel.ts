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
import { ProgramRows } from "./program-rows.ts";
import { buildProgram, type ProgramInput, type ServerDefinition } from "./programs.ts";
import {
  isServer,
  type Program,
  type ProgramKind,
  type ProjectPrograms,
} from "./project-programs.ts";
import { quoteCommand } from "./typed-command.ts";

export const PROGRAMS_KEYS = {
  run: CONFIRM,
  output: "f",
  stop: "x",
  ...TELL_KEYS,
  add: "n",
  edit: "e",
  remove: "d",
  copy: "c",
  open: "o",
  rename: "shift+r",
} as const;

export type ProgramsHost = {
  programs: Pick<
    ProjectPrograms,
    | "all"
    | "count"
    | "startOrRestart"
    | "stop"
    | "stopAll"
    | "checkPorts"
    | "add"
    | "change"
    | "remove"
    | "addCopy"
    | "findUnusedInstance"
  >;
  reports: AgentReports;
  showOutput: ShowOutput;
  prompts: Prompts;
  openInBrowser(url: string): Promise<string | undefined>;
};

const PROGRAM_KINDS: ProgramKind[] = ["server", "job"];

export class ProgramsPanel extends RowsPanel<Program, ProgramRows> implements Panel {
  readonly name = "programs";

  constructor(
    theme: Paint,
    private readonly host: ProgramsHost,
  ) {
    super(theme, new ProgramRows(theme, host.programs));
  }

  title(): string {
    return "Programs";
  }

  render(width: number, look: Look): string[] {
    const isTelling = (program: Program) => this.host.reports.isAutoTelling(program.name);
    return this.rows.render(width, {
      ...look,
      hint: formatCommandHint(look, this.rows.chosen()),
      isTelling,
    });
  }

  handleDoubleClick(): void {
    this.showChosenOutput();
  }

  summary(): string | undefined {
    const { programs } = this.host;
    if (!programs.all) return undefined;
    const starting = programs.count("starting");
    if (starting > 0)
      return `Programs ${drawStatusIcon(this.theme, "running", 0)} ${starting} starting`;
    const up = programs.count("running");
    const failed = programs.count("fail");
    const counts = [
      up > 0 && `${up} up`,
      failed > 0 && `${failed}${drawStatusIcon(this.theme, "fail", 0)}`,
    ];
    return `Programs ${counts.filter(Boolean).join(" ") || drawStatusIcon(this.theme, "idle", 0)}`;
  }

  private showChosenOutput(): void {
    const program = this.rows.chosen();
    const { showOutput, reports } = this.host;
    if (program) streamOutput(showOutput, program, reports);
  }

  private async removeIfConfirmed(program: Program): Promise<void> {
    if (!(await this.host.prompts.confirm(`Remove the program ${program.name}?`))) return;
    this.rows.setNote(this.host.programs.remove(program));
  }

  keys(): Key[] {
    const { programs, reports } = this.host;
    return [
      {
        key: PROGRAMS_KEYS.run,
        hint: "start",
        act: this.actOnChosen((program) => programs.startOrRestart(program)),
      },
      { key: PROGRAMS_KEYS.output, hint: "output", act: () => this.showChosenOutput() },
      {
        key: PROGRAMS_KEYS.stop,
        hint: "stop",
        act: this.actOnChosen((program) => programs.stop(program)),
      },
      ...buildTellKeys({
        tell: this.actOnChosen((program) => reports.tellAgent(program.buildReport())),
        toggle: this.actOnChosen((program) => reports.toggleAutoTell(program.name)),
      }),
      { key: PROGRAMS_KEYS.add, hint: "new", act: () => void this.addProgram() },
      {
        key: PROGRAMS_KEYS.edit,
        hint: "edit",
        act: this.actOnChosen((program) => this.editProgram(program)),
      },
      {
        key: PROGRAMS_KEYS.remove,
        hint: "delete",
        act: this.actOnChosen((program) => this.removeIfConfirmed(program)),
      },
      {
        key: PROGRAMS_KEYS.copy,
        hint: "copy",
        act: this.actOnChosen((program) => this.startCopy(program)),
      },
      {
        key: PROGRAMS_KEYS.open,
        hint: "browser",
        act: this.actOnChosen((program) => this.openInBrowser(program)),
      },
      {
        key: PROGRAMS_KEYS.rename,
        hint: "rename",
        act: this.actOnChosen((program) => this.renameProgram(program)),
      },
    ];
  }

  private async renameProgram(program: Program): Promise<void> {
    const name = await askForNewName(this.host.prompts, program.name);
    if (name)
      this.rows.setNote(this.host.programs.change(program, { ...program.toDefinition(), name }));
  }

  refresh(): void {
    void this.host.programs.checkPorts();
  }

  isBusy(): boolean {
    return (this.host.programs.all ?? []).some((program) => program.isBusy);
  }

  close(): void {
    void this.host.programs.stopAll();
  }

  private async addProgram(): Promise<void> {
    const answer = await this.host.prompts.askText("A server or a job?");
    if (answer === undefined) return;
    const kind = PROGRAM_KINDS.find((known) => known === answer.trim().toLowerCase());
    if (!kind) return this.rows.setNote("Type server or job");
    const definition = await this.promptForProgram(kind);
    if (definition) this.rows.setNote(this.host.programs.add(kind, definition));
  }

  private async editProgram(program: Program): Promise<void> {
    if (program.isCopy) return this.rows.setNote(`Edit ${program.toDefinition().name} instead`);
    const definition = await this.promptForProgram(program.kind, program.toDefinition());
    if (definition) this.rows.setNote(this.host.programs.change(program, definition));
  }

  private async startCopy(program: Program): Promise<void> {
    const { prompts, programs } = this.host;
    const unusedInstance = String(programs.findUnusedInstance(program));
    const answer = await prompts.askText(
      `Instance number for another ${program.toDefinition().name}`,
      unusedInstance,
    );
    if (answer === undefined) return;
    const copy = programs.addCopy(program, Number(answer));
    if (typeof copy === "string") return this.rows.setNote(copy);
    await programs.startOrRestart(copy);
  }

  private async openInBrowser(program: Program): Promise<void> {
    const found = isServer(program)
      ? program.findBrowserUrl()
      : { refusal: `${program.name} names no port to open` };
    this.rows.setNote(
      "refusal" in found ? found.refusal : await this.host.openInBrowser(found.url),
    );
  }

  private async promptForProgram(
    kind: ProgramKind,
    current?: ServerDefinition,
  ): Promise<ServerDefinition | undefined> {
    const commandInput = await this.promptForCommand(current);
    const input =
      commandInput && kind === "server"
        ? await this.promptForServerFields(commandInput, current)
        : commandInput;
    if (!input) return undefined;
    const built = buildProgram(input);
    if (typeof built !== "string") return built;
    this.rows.setNote(built);
    return undefined;
  }

  private async promptForCommand(current?: ServerDefinition): Promise<ProgramInput | undefined> {
    const { prompts } = this.host;
    const name = await prompts.askText("Program's name", current?.name);
    if (name === undefined) return undefined;
    const command = await prompts.askText(
      `Command that ${name} runs`,
      current && quoteCommand(current.command),
    );
    if (command === undefined) return undefined;
    const folder = await prompts.askText(
      "Folder to run it in (empty for the project's)",
      current && (current.cwd ?? ""),
    );
    return folder === undefined ? undefined : { name, command, folder };
  }

  private async promptForServerFields(
    input: ProgramInput,
    current?: ServerDefinition,
  ): Promise<ProgramInput | undefined> {
    const { prompts } = this.host;
    const port = await prompts.askText(
      "Port it listens on (empty for none)",
      current && String(current.port ?? ""),
    );
    if (port === undefined) return undefined;
    const stop = await prompts.askText(
      "Command that stops it (empty to stop its process)",
      current && quoteCommand(current.stop ?? []),
    );
    if (stop === undefined) return undefined;
    if (!stop.trim()) return { ...input, port, stop };
    const logs = await prompts.askText(
      "Command that shows its logs (empty for none)",
      current && quoteCommand(current.logs ?? []),
    );
    return logs === undefined ? undefined : { ...input, port, stop, logs };
  }
}
