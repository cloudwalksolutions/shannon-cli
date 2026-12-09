import type { Paint } from "./frame.ts";
import { isServer, type Program } from "./project-programs.ts";
import { RowList } from "./row-list.ts";
import type { Server } from "./server.ts";
import { drawStatusRow, formatSeconds, type StatusRow } from "./status-row.ts";

const WORDS = { loading: "No programs: add .shannon/programs.yaml" };

function pickIconStatus({ status }: Server): StatusRow["status"] {
  if (status === "starting") return "running";
  return status === "running" ? "up" : status;
}

function formatDetail(program: Program): string {
  if (isServer(program)) {
    if (program.status === "elsewhere") return "runs elsewhere";
    return program.port === undefined ? "server" : `server :${program.port}`;
  }
  const ms = program.elapsed();
  if (ms !== undefined) return `job ${formatSeconds(ms, 0)}`;
  const lastMs = program.lastMs();
  return lastMs === undefined ? "job" : `job ${formatSeconds(lastMs, 1)}`;
}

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
    const drawRow = (program: Program) => {
      const status = isServer(program) ? pickIconStatus(program) : program.status;
      return drawStatusRow(this.theme, { status, name: program.name, detail: formatDetail(program) }, width, look.spin);
    };
    return this.renderEach(width, look, WORDS, drawRow, look.hint);
  }
}
