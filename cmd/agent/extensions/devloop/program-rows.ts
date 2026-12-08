import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { isServer, type Program } from "./project-programs.ts";
import { RowList } from "./row-list.ts";
import type { Server } from "./server.ts";

const WORDS = { loading: "No programs: add .shannon/programs.yaml" };

const formatSeconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

export class ProgramRows extends RowList<Program> {
  constructor(
    theme: Paint,
    private readonly programs: { all: Program[] | undefined },
  ) {
    super(theme, (program) => program.name);
    this.show({ items: programs.all });
  }

  render(width: number, look: { focused: boolean; spin: number; rows: number; hint?: string }): string[] {
    this.show({ items: this.programs.all });
    return this.renderEach(width, look, WORDS, (program) => this.renderRow(program, width, look.spin), look.hint);
  }

  private renderRow(program: Program, width: number, spin: number): string {
    const icon = statusIcon(this.theme, isServer(program) ? pickIconStatus(program) : program.status, spin);
    return spread(`${icon} ${program.name}`, describe(program), width);
  }
}

function pickIconStatus({ status }: Server) {
  if (status === "starting") return "running";
  return status === "running" ? "up" : status;
}

function describe(program: Program): string {
  if (isServer(program)) {
    if (program.status === "elsewhere") return "runs elsewhere";
    return program.port === undefined ? "server" : `server :${program.port}`;
  }
  const ms = program.elapsed();
  if (ms !== undefined) return `job ${formatSeconds(ms, 0)}`;
  const lastMs = program.lastMs();
  return lastMs === undefined ? "job" : `job ${formatSeconds(lastMs, 1)}`;
}
