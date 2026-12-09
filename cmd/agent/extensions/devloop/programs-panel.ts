import type { Ask } from "./ask.ts";
import type { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { type ShowOutput, streamOutput } from "./output.ts";
import { CONFIRM, formatCommandHint, type Key, type Look, type Panel, RowsPanel, writeBadge } from "./panel.ts";
import { ProgramRows } from "./program-rows.ts";
import { buildProgram, type ServerDefinition, type TypedProgram } from "./programs.ts";
import { isCopy, isServer, type Program, type ProgramKind, type ProjectPrograms } from "./project-programs.ts";
import type { ServerStatus } from "./server.ts";
import { quoteCommand } from "./typed-command.ts";

export const PROGRAMS_KEYS = {
  run: CONFIRM,
  output: "o",
  stop: "x",
  tellAgent: "t",
  add: "n",
  edit: "e",
  remove: "d",
  copy: "c",
  open: "b",
} as const;

export type ProgramsHost = {
  programs: Pick<
    ProjectPrograms,
    | "all"
    | "count"
    | "start"
    | "stop"
    | "stopAll"
    | "check"
    | "add"
    | "change"
    | "remove"
    | "addCopy"
    | "findUnusedInstance"
  >;
  reports: FailureReports;
  showOutput: ShowOutput;
  ask: Ask;
  openInBrowser(url: string): Promise<string | undefined>;
};

const KINDS: ProgramKind[] = ["server", "job"];

const ANSWERING: ServerStatus[] = ["running", "elsewhere"];

const isOnItsWay = (program: Program) =>
  isServer(program) ? program.status === "starting" || program.status === "stopping" : program.isBusy;

export class ProgramsPanel extends RowsPanel<Program, ProgramRows> implements Panel {
  constructor(
    theme: Paint,
    private readonly host: ProgramsHost,
  ) {
    super(theme, new ProgramRows(theme, host.programs));
  }

  title(): string {
    return "Programs";
  }

  badge(): string {
    return writeBadge(this.rows.position(), this.host.reports);
  }

  render(width: number, look: Look): string[] {
    return this.rows.render(width, { ...look, hint: formatCommandHint(look, this.rows.chosen()) });
  }

  doubleClicked(): void {
    this.showChosenOutput();
  }

  summary(): string | undefined {
    const { programs } = this.host;
    if (!programs.all) return undefined;
    const starting = programs.count("starting");
    if (starting > 0) return `Programs ${statusIcon(this.theme, "running", 0)} ${starting} starting`;
    const up = programs.count("running");
    const failed = programs.count("fail");
    const counted = [up > 0 && `${up} up`, failed > 0 && `${failed}${statusIcon(this.theme, "fail", 0)}`];
    return `Programs ${counted.filter(Boolean).join(" ") || statusIcon(this.theme, "idle", 0)}`;
  }

  private showChosenOutput(): void {
    const program = this.rows.chosen();
    if (program) streamOutput(this.host.showOutput, program);
  }

  private async removeIfConfirmed(program: Program): Promise<void> {
    if (!(await this.host.ask.whether(`Remove the program ${program.name}?`))) return;
    this.rows.say(this.host.programs.remove(program));
  }

  keys(): Key[] {
    const { programs, reports } = this.host;
    const actOnChosen = (act: (program: Program) => unknown) => this.actOnChosen(act);
    const remove = (program: Program) => this.removeIfConfirmed(program);
    return [
      { key: PROGRAMS_KEYS.run, hint: "start", act: actOnChosen((program) => programs.start(program)) },
      { key: PROGRAMS_KEYS.output, hint: "output", act: () => this.showChosenOutput() },
      { key: PROGRAMS_KEYS.stop, hint: "stop", act: actOnChosen((program) => programs.stop(program)) },
      { key: PROGRAMS_KEYS.tellAgent, hint: "tell agent", act: () => reports.flip() },
      { key: PROGRAMS_KEYS.add, hint: "new", act: () => void this.addProgram() },
      { key: PROGRAMS_KEYS.edit, hint: "edit", act: actOnChosen((program) => this.editProgram(program)) },
      { key: PROGRAMS_KEYS.remove, hint: "delete", act: actOnChosen(remove) },
      { key: PROGRAMS_KEYS.copy, hint: "copy", act: actOnChosen((program) => this.startCopy(program)) },
      { key: PROGRAMS_KEYS.open, hint: "browser", act: actOnChosen((program) => this.openInBrowser(program)) },
    ];
  }

  reload(): void {
    void this.host.programs.check();
  }

  busy(): boolean {
    return (this.host.programs.all ?? []).some(isOnItsWay);
  }

  stop(): void {
    void this.host.programs.stopAll();
  }

  private async addProgram(): Promise<void> {
    const answered = await this.host.ask.for("A server or a job?");
    if (answered === undefined) return;
    const kind = KINDS.find((known) => known === answered.trim().toLowerCase());
    if (!kind) return this.rows.say("Type server or job");
    const typed = await this.askForAProgram(kind);
    if (typed) this.rows.say(this.host.programs.add(kind, typed));
  }

  private async editProgram(program: Program): Promise<void> {
    if (isCopy(program)) return this.rows.say(`Edit ${program.toDefinition().name} instead`);
    const typed = await this.askForAProgram(isServer(program) ? "server" : "job", program.toDefinition());
    if (typed) this.rows.say(this.host.programs.change(program, typed));
  }

  private async startCopy(program: Program): Promise<void> {
    const { ask, programs } = this.host;
    const unused = String(programs.findUnusedInstance(program));
    const typed = await ask.for(`Instance number for another ${program.toDefinition().name}`, unused);
    if (typed === undefined) return;
    const copy = programs.addCopy(program, Number(typed));
    if (typeof copy === "string") return this.rows.say(copy);
    await programs.start(copy);
  }

  private async openInBrowser(program: Program): Promise<void> {
    const port = isServer(program) ? program.port : undefined;
    if (!isServer(program) || port === undefined) return this.rows.say(`${program.name} names no port to open`);
    if (!ANSWERING.includes(program.status)) return this.rows.say(`Start ${program.name} first`);
    this.rows.say(await this.host.openInBrowser(`http://localhost:${port}`));
  }

  private async askForAProgram(kind: ProgramKind, now?: ServerDefinition): Promise<ServerDefinition | undefined> {
    const typed = await this.askWhatItRuns(now);
    const asAServer = typed && kind === "server" ? await this.askHowItListensAndStops(typed, now) : typed;
    if (!asAServer) return undefined;
    const built = buildProgram(asAServer);
    if (typeof built !== "string") return built;
    this.rows.say(built);
    return undefined;
  }

  private async askWhatItRuns(now?: ServerDefinition): Promise<TypedProgram | undefined> {
    const { ask } = this.host;
    const name = await ask.for("Program's name", now?.name);
    if (name === undefined) return undefined;
    const command = await ask.for(`Command that ${name} runs`, now && quoteCommand(now.command));
    if (command === undefined) return undefined;
    const folder = await ask.for("Folder to run it in (empty for the project's)", now && (now.cwd ?? ""));
    return folder === undefined ? undefined : { name, command, folder };
  }

  private async askHowItListensAndStops(
    typed: TypedProgram,
    now?: ServerDefinition,
  ): Promise<TypedProgram | undefined> {
    const { ask } = this.host;
    const port = await ask.for("Port it listens on (empty for none)", now && String(now.port ?? ""));
    if (port === undefined) return undefined;
    const stop = await ask.for(
      "Command that stops it (empty to stop its process)",
      now && quoteCommand(now.stop ?? []),
    );
    if (stop === undefined) return undefined;
    if (!stop.trim()) return { ...typed, port, stop };
    const logs = await ask.for("Command that shows its logs (empty for none)", now && quoteCommand(now.logs ?? []));
    return logs === undefined ? undefined : { ...typed, port, stop, logs };
  }
}
