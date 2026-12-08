import { type Static, Type } from "typebox";
import { closed } from "./schema.ts";
import { NameRules } from "./text.ts";
import { splitTypedCommand } from "./typed-command.ts";

const PROGRAM_NAMES = new NameRules("program");

export const HIGHEST_PORT = 65535;

const runsACommand = { name: Type.String(), command: Type.Array(Type.String()), cwd: Type.Optional(Type.String()) };

export const JobSchema = closed(runsACommand);

export const ServerSchema = closed({
  ...runsACommand,
  port: Type.Optional(Type.Integer({ minimum: 1, maximum: HIGHEST_PORT })),
  stop: Type.Optional(Type.Array(Type.String())),
  logs: Type.Optional(Type.Array(Type.String())),
});

export type JobDefinition = Static<typeof JobSchema>;

export type ServerDefinition = Static<typeof ServerSchema>;

export type ProgramDefinitions = { servers: ServerDefinition[]; jobs: JobDefinition[] };

const runsSomething = (command: string[] | undefined) => Boolean(command?.[0]?.trim());

export function validateProgram(program: ServerDefinition, others: { name: string }[]): string | undefined {
  const isTaken = (named: string) => others.some((other) => other.name === named);
  const invalidName = PROGRAM_NAMES.validate(program.name, isTaken);
  if (invalidName) return invalidName;
  if (!runsSomething(program.command)) return "A program needs a command";
  if (program.stop && !runsSomething(program.stop)) return "Its stop needs a command";
  if (program.logs && !program.stop) return "A logs command is only for a server with a stop command";
  return program.logs && !runsSomething(program.logs) ? "Its logs needs a command" : undefined;
}

export type TypedProgram = {
  name: string;
  command: string;
  folder: string;
  port?: string;
  stop?: string;
  logs?: string;
};

const isAPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= HIGHEST_PORT;

export function buildProgram(typed: TypedProgram): ServerDefinition | string {
  const command = splitTypedCommand(typed.command);
  const stop = splitTypedCommand(typed.stop ?? "");
  const logs = splitTypedCommand(typed.logs ?? "");
  if (!command || !stop || !logs) return "The command has a quote that is never closed";
  const port = typed.port?.trim() ? Number(typed.port) : undefined;
  if (port !== undefined && !isAPort(port)) return `The port must be a number from 1 to ${HIGHEST_PORT}`;
  const cwd = typed.folder.trim();
  return {
    name: typed.name.trim(),
    command,
    ...(cwd && { cwd }),
    ...(port !== undefined && { port }),
    ...(stop.length > 0 && { stop }),
    ...(logs.length > 0 && { logs }),
  };
}

export function validatePrograms({ servers, jobs }: ProgramDefinitions): string[] {
  const listed = [
    ...servers.map((server, at) => ({ program: server, where: `servers.${at}` })),
    ...jobs.map((job, at) => ({ program: job, where: `jobs.${at}` })),
  ];
  return listed.flatMap(({ program, where }, at) => {
    const earlier = listed.slice(0, at).map((other) => other.program);
    const invalid = validateProgram(program, earlier);
    return invalid ? [`${where}: ${invalid}`] : [];
  });
}
