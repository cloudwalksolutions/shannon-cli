import { type Static, Type } from "typebox";
import { closed } from "./schema.ts";
import { NameRules } from "./text.ts";

const PROGRAM_NAMES = new NameRules("program");

const HIGHEST_PORT = 65535;

const runsACommand = { name: Type.String(), command: Type.Array(Type.String()), cwd: Type.Optional(Type.String()) };

export const JobSchema = closed(runsACommand);

export const ServerSchema = closed({
  ...runsACommand,
  port: Type.Optional(Type.Integer({ minimum: 1, maximum: HIGHEST_PORT })),
  stop: Type.Optional(Type.Array(Type.String())),
});

export type JobDefinition = Static<typeof JobSchema>;

export type ServerDefinition = Static<typeof ServerSchema>;

export type ProgramDefinitions = { servers: ServerDefinition[]; jobs: JobDefinition[] };

const runsSomething = (command: string[] | undefined) => Boolean(command?.[0]?.trim());

export function validateProgram(program: ServerDefinition, others: { name: string }[]): string | undefined {
  const taken = (named: string) => others.some((other) => other.name === named);
  const invalidName = PROGRAM_NAMES.validate(program.name, taken);
  if (invalidName) return invalidName;
  if (!runsSomething(program.command)) return "A program needs a command";
  return program.stop && !runsSomething(program.stop) ? "Its stop needs a command" : undefined;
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
