import type { Paint } from "./frame.ts";
import { type Described, formatSeconds, ItemRows } from "./item-rows.ts";
import { isServer, type Program } from "./project-programs.ts";
import type { Server } from "./server.ts";

const WORDS = { loading: "No programs: add .shannon/programs.yaml" };

function pickIconStatus({ status }: Server) {
  if (status === "starting") return "running";
  return status === "running" ? "up" : status;
}

function describeBeside(program: Program): string {
  if (isServer(program)) {
    if (program.status === "elsewhere") return "runs elsewhere";
    return program.port === undefined ? "server" : `server :${program.port}`;
  }
  const ms = program.elapsed();
  if (ms !== undefined) return `job ${formatSeconds(ms, 0)}`;
  const lastMs = program.lastMs();
  return lastMs === undefined ? "job" : `job ${formatSeconds(lastMs, 1)}`;
}

const describe = (program: Program): Described => ({
  icon: isServer(program) ? pickIconStatus(program) : program.status,
  beside: describeBeside(program),
});

export class ProgramRows extends ItemRows<Program> {
  constructor(theme: Paint, programs: { all: Program[] | undefined }) {
    super(theme, programs, WORDS, describe);
  }
}
