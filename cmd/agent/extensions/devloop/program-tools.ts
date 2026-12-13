import { type Static, type TObject, Type } from "typebox";
import { isServer, type Program, type ProjectPrograms } from "./project-programs.ts";
import type { Server } from "./server.ts";
import { sanitizeText } from "./text.ts";

export const DEFAULT_LOG_LINES = 100;

const NameParams = Type.Object({
  name: Type.String({ description: "The program's name, as list_programs gives it" }),
});

const LogsParams = Type.Object({
  ...NameParams.properties,
  lines: Type.Optional(
    Type.Integer({
      minimum: 1,
      description: `How many of its last lines, ${DEFAULT_LOG_LINES} if left out`,
    }),
  ),
});

const StartParams = Type.Object({
  ...NameParams.properties,
  instance: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        "Start another copy of a server instead: copy n listens n ports above the server's own port, which it is given in PORT. Leave out for the server itself.",
    }),
  ),
});

type ToolParams = Static<typeof LogsParams> & Static<typeof StartParams>;

export type ToolAnswer = { text: string; details: object };

export type AgentTool<Params extends TObject = TObject> = {
  name: string;
  description: string;
  parameters: Params;
  execute(params: Static<Params>): Promise<string | ToolAnswer>;
};

export const toToolAnswer = (answer: string | ToolAnswer): ToolAnswer =>
  typeof answer === "string" ? { text: answer, details: {} } : answer;

type Programs = Pick<
  ProjectPrograms,
  "all" | "find" | "startOrRestart" | "stop" | "checkPorts" | "addCopy"
>;

function describeStatus(program: Program): string {
  if (program.status === "elsewhere") return "runs elsewhere";
  if (program.isOnOlderDefinition)
    return `${program.status} an older definition (restart it to use the file's)`;
  return program.status;
}

function describeProgram(program: Program): string {
  const facts = [
    program.kind,
    describeStatus(program),
    program.port !== undefined && `port ${program.port}`,
    `runs: ${program.quoteCommand()}`,
  ];
  return `${program.name}: ${facts.filter(Boolean).join(", ")}`;
}

export const takeLastLines = (output: string, count: number) =>
  output.trimEnd().split(/\r?\n/).slice(-count).map(sanitizeText).join("\n");

const describeRunningElsewhere = (server: Server) =>
  `${server.name} already runs outside Shannon: its port ${server.port} answers. It is the user's, so it was left alone.`;

export function buildProgramTools(programs: Programs): AgentTool[] {
  const findThenRun = (run: (program: Program, params: ToolParams) => Promise<string> | string) => {
    return async (params: ToolParams) => {
      await programs.checkPorts();
      const program = programs.find(params.name);
      if (program) return run(program, params);
      const names = (programs.all ?? []).map((other) => other.name).join(", ");
      return `There is no program called ${params.name}. The programs are: ${names}`;
    };
  };
  const start = async (found: Program, { instance }: ToolParams) => {
    const program = instance === undefined ? found : programs.addCopy(found, instance);
    if (typeof program === "string") return program;
    await programs.startOrRestart(program);
    if (!isServer(program))
      return `${program.name} ${program.status === "pass" ? "passed" : describeFailure(program)}`;
    if (program.status === "elsewhere") return describeRunningElsewhere(program);
    return program.status === "running" ? `${program.name} is running` : describeFailure(program);
  };
  const stop = async (program: Program) => {
    if (program.status === "elsewhere") return describeRunningElsewhere(program as Server);
    if (!program.isUp) return `${program.name} is not running`;
    await programs.stop(program);
    return `${program.name} is ${program.status === "fail" ? "still up: stopping it failed" : "stopped"}`;
  };
  const tools: AgentTool<TObject>[] = [
    {
      name: "list_programs",
      description:
        "List the project's servers and jobs from .shannon/programs: what each is, whether it is running, its port and its command.",
      parameters: Type.Object({}),
      execute: async () => {
        await programs.checkPorts();
        if (!programs.all)
          return "This project has no .shannon/programs.yaml, so there are no programs to start.";
        return programs.all.map(describeProgram).join("\n");
      },
    },
    {
      name: "read_program_logs",
      description:
        "Read the last lines one of the project's programs has printed since Shannon started it.",
      parameters: LogsParams,
      execute: findThenRun((program, { lines = DEFAULT_LOG_LINES }) => {
        return (
          takeLastLines(program.readOutput() ?? "", lines) || `${program.name} has printed nothing`
        );
      }),
    },
    {
      name: "start_program",
      description:
        "Start one of the project's servers, or restart it if Shannon already runs it, or run one of its jobs to its end. Answers once the server is up or the job has ended. With an instance number, starts another copy of a server on its own port.",
      parameters: StartParams,
      execute: findThenRun(start),
    },
    {
      name: "stop_program",
      description: "Stop one of the project's programs that Shannon started.",
      parameters: NameParams,
      execute: findThenRun(stop),
    },
  ];
  return tools;
}

function describeFailure(program: Program): string {
  const lastLines = takeLastLines(program.readOutput() ?? "", DEFAULT_LOG_LINES);
  return `${program.name} has failed. What it printed last:\n${lastLines}`;
}
