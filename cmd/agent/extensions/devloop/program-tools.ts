import { type Static, type TObject, Type } from "typebox";
import { isServer, type Program, type ProjectPrograms } from "./project-programs.ts";
import type { Server } from "./server.ts";
import { visibleText } from "./text.ts";

const LINES_READ = 100;

const ASK_AGAIN_EVERY_MS = 200;

const Named = Type.Object({ name: Type.String({ description: "The program's name, as list_programs gives it" }) });

const Logs = Type.Object({
  ...Named.properties,
  lines: Type.Optional(
    Type.Integer({ minimum: 1, description: `How many of its last lines, ${LINES_READ} if left out` }),
  ),
});

const Started = Type.Object({
  ...Named.properties,
  instance: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        "Start another copy of a server instead: copy n listens n ports above the server's own port, which it is given in PORT. Leave out for the server itself.",
    }),
  ),
});

type Asked = Static<typeof Logs> & Static<typeof Started>;

export type ProgramTool<Params extends TObject = TObject> = {
  name: string;
  does: string;
  parameters: Params;
  answer(params: Static<Params>): Promise<string>;
};

type Programs = Pick<ProjectPrograms, "all" | "find" | "start" | "stop" | "check" | "addCopy">;

const describeStatus = (program: Program) => (program.status === "elsewhere" ? "runs elsewhere" : program.status);

function describeProgram(program: Program): string {
  const facts = [
    isServer(program) ? "server" : "job",
    describeStatus(program),
    isServer(program) && program.port !== undefined && `port ${program.port}`,
    `runs: ${program.quoteCommand()}`,
  ];
  return `${program.name}: ${facts.filter(Boolean).join(", ")}`;
}

const readOutput = (program: Program) => (isServer(program) ? program.readOutput() : (program.lastOutput() ?? ""));

const takeLastLines = (output: string, count: number) =>
  output.trimEnd().split(/\r?\n/).slice(-count).map(visibleText).join("\n");

const explainLeavingAlone = (server: Server) =>
  `${server.name} already runs outside Shannon: its port ${server.port} answers. It is the user's, so it was left alone.`;

async function waitUntilStarted(server: Server): Promise<void> {
  while (server.status === "starting") await new Promise((later) => setTimeout(later, ASK_AGAIN_EVERY_MS));
}

export function buildProgramTools(programs: Programs): ProgramTool[] {
  const answerAboutNamedProgram = (act: (program: Program, params: Asked) => Promise<string> | string) => {
    return async (params: Asked) => {
      await programs.check();
      const program = programs.find(params.name);
      if (program) return act(program, params);
      const names = (programs.all ?? []).map((each) => each.name).join(", ");
      return `There is no program called ${params.name}. The programs are: ${names}`;
    };
  };
  const start = async (named: Program, { instance }: Asked) => {
    const program = instance === undefined ? named : programs.addCopy(named, instance);
    if (typeof program === "string") return program;
    await programs.start(program);
    if (!isServer(program)) return `${program.name} ${program.status === "pass" ? "passed" : describeFailure(program)}`;
    if (program.status === "elsewhere") return explainLeavingAlone(program);
    await waitUntilStarted(program);
    return program.status === "running" ? `${program.name} is running` : describeFailure(program);
  };
  const stop = async (program: Program) => {
    if (program.status === "elsewhere") return explainLeavingAlone(program as Server);
    const up = isServer(program) ? program.isOurs : program.isBusy;
    if (!up) return `${program.name} is not running`;
    await programs.stop(program);
    return `${program.name} is ${program.status === "fail" ? "still up: stopping it failed" : "stopped"}`;
  };
  const tools: ProgramTool<TObject>[] = [
    {
      name: "list_programs",
      does: "List the project's servers and jobs from .shannon/programs: what each is, whether it is running, its port and its command.",
      parameters: Type.Object({}),
      answer: async () => {
        await programs.check();
        if (!programs.all) return "This project has no .shannon/programs.yaml, so there are no programs to start.";
        return programs.all.map(describeProgram).join("\n");
      },
    },
    {
      name: "read_program_logs",
      does: "Read the last lines one of the project's programs has printed since Shannon started it.",
      parameters: Logs,
      answer: answerAboutNamedProgram((program, { lines = LINES_READ }) => {
        return takeLastLines(readOutput(program), lines) || `${program.name} has printed nothing`;
      }),
    },
    {
      name: "start_program",
      does: "Start one of the project's servers, or restart it if Shannon already runs it, or run one of its jobs to its end. Answers once the server is up or the job has ended. With an instance number, starts another copy of a server on its own port.",
      parameters: Started,
      answer: answerAboutNamedProgram(start),
    },
    {
      name: "stop_program",
      does: "Stop one of the project's programs that Shannon started.",
      parameters: Named,
      answer: answerAboutNamedProgram(stop),
    },
  ];
  return tools;
}

function describeFailure(program: Program): string {
  const printed = takeLastLines(readOutput(program), LINES_READ);
  return `${program.name} has failed. What it printed last:\n${printed}`;
}
