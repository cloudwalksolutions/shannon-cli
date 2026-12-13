import { type Static, Type } from "typebox";
import { defineStrictObject } from "./schema.ts";
import { validateName } from "./text.ts";
import { splitTypedCommand } from "./typed-command.ts";

export const HIGHEST_PORT = 65535;

const commandProperties = {
  name: Type.String(),
  command: Type.Array(Type.String()),
  cwd: Type.Optional(Type.String()),
};

export const JobSchema = defineStrictObject(commandProperties);

export const ServerSchema = defineStrictObject({
  ...commandProperties,
  port: Type.Optional(Type.Integer({ minimum: 1, maximum: HIGHEST_PORT })),
  stop: Type.Optional(Type.Array(Type.String())),
  logs: Type.Optional(Type.Array(Type.String())),
});

export type JobDefinition = Static<typeof JobSchema>;

export type ServerDefinition = Static<typeof ServerSchema>;

export type ProgramDefinitions = { servers: ServerDefinition[]; jobs: JobDefinition[] };

const hasCommand = (command: string[] | undefined) => Boolean(command?.[0]?.trim());

export function validateProgram(
  program: ServerDefinition,
  others: { name: string }[],
): string | undefined {
  const isTaken = (named: string) => others.some((other) => other.name === named);
  const invalidName = validateName("program", program.name, isTaken);
  if (invalidName) return invalidName;
  if (!hasCommand(program.command)) return "A program needs a command";
  if (program.stop && !hasCommand(program.stop)) return "Its stop needs a command";
  if (program.logs && !program.stop)
    return "A logs command is only for a server with a stop command";
  return program.logs && !hasCommand(program.logs) ? "Its logs needs a command" : undefined;
}

export type ProgramInput = {
  name: string;
  command: string;
  folder: string;
  port?: string;
  stop?: string;
  logs?: string;
};

const isValidPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= HIGHEST_PORT;

export function buildProgram(input: ProgramInput): ServerDefinition | string {
  const command = splitTypedCommand(input.command);
  const stop = splitTypedCommand(input.stop ?? "");
  const logs = splitTypedCommand(input.logs ?? "");
  if (!command || !stop || !logs) return "The command has a quote that is never closed";
  const port = input.port?.trim() ? Number(input.port) : undefined;
  if (port !== undefined && !isValidPort(port))
    return `The port must be a number from 1 to ${HIGHEST_PORT}`;
  const cwd = input.folder.trim();
  return {
    name: input.name.trim(),
    command,
    ...(cwd && { cwd }),
    ...(port !== undefined && { port }),
    ...(stop.length > 0 && { stop }),
    ...(logs.length > 0 && { logs }),
  };
}

export function validatePrograms({ servers, jobs }: ProgramDefinitions): string[] {
  const entries = [
    ...servers.map((server, index) => ({ program: server, path: `servers.${index}` })),
    ...jobs.map((job, index) => ({ program: job, path: `jobs.${index}` })),
  ];
  return entries.flatMap(({ program, path }, index) => {
    const earlier = entries.slice(0, index).map((other) => other.program);
    const problem = validateProgram(program, earlier);
    return problem ? [`${path}: ${problem}`] : [];
  });
}
