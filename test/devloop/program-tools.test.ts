import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildProgramTools } from "../../cmd/agent/extensions/devloop/program-tools.ts";
import type { ProgramDefinitions } from "../../cmd/agent/extensions/devloop/programs.ts";
import { openPrograms } from "./panels.ts";

const api = { name: "api", command: ["make", "watch"], port: 8100 };
const worker = { name: "worker", command: ["make", "work"] };
const migrate = { name: "migrate", command: ["make", "migrate"] };
const all = { servers: [api, worker], jobs: [migrate] };

function buildTools(...definitions: [(ProgramDefinitions | undefined)?]) {
  const given = openPrograms({ programs: definitions.length ? definitions[0] : all });
  const tools = buildProgramTools(given.programs);
  const callTool = (name: string, params: object = {}) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`no tool called ${name}`);
    return tool.execute(params as never);
  };
  return { ...given, callTool };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("the tools the agent has for a project's programs", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("say there is nothing to list while the project has no file saying how it runs", async () => {
    expect(await buildTools(undefined).callTool("list_programs")).toBe(
      "This project has no .shannon/programs.yaml, so there are no programs to start.",
    );
  });

  it.each(["read_program_logs", "start_program", "stop_program"])(
    "name the programs there are when %s is asked about one there is not",
    async (tool) => {
      expect(await buildTools().callTool(tool, { name: "web" })).toBe(
        "There is no program called web. The programs are: api, worker, migrate",
      );
    },
  );

  it("neither start nor stop a server that already runs elsewhere, and say whose it is", async () => {
    const { callTool, openPorts, started } = buildTools();
    openPorts.add(8100);

    const answers = [
      await callTool("start_program", { name: "api" }),
      await callTool("stop_program", { name: "api" }),
    ];

    expect({ answers, started }).toEqual({
      answers: Array(2).fill(
        "api already runs outside Shannon: its port 8100 answers. It is the user's, so it was left alone.",
      ),
      started: [],
    });
  });

  it("say why there is no such copy when it is asked to start an instance of a program that cannot have one", async () => {
    const { callTool, started } = buildTools();

    const answer = await callTool("start_program", { name: "worker", instance: 1 });

    expect({ answer, started }).toEqual({
      answer: "worker names no port, so a copy would be the same program",
      started: [],
    });
  });

  it("leave alone a copy whose port already answers, and say whose it is", async () => {
    const { callTool, openPorts, started } = buildTools();
    openPorts.add(8101);

    const answer = await callTool("start_program", { name: "api", instance: 1 });

    expect({ answer, started }).toEqual({
      answer:
        "api #1 already runs outside Shannon: its port 8101 answers. It is the user's, so it was left alone.",
      started: [],
    });
  });

  it("start a copy of a server on the instance asked for, list it, and stop it by the name it is listed under", async () => {
    const { callTool, openPorts, started } = buildTools({ servers: [api], jobs: [] });

    const starting = callTool("start_program", { name: "api", instance: 2 });
    await settle();
    openPorts.add(8102);
    await vi.advanceTimersByTimeAsync(1000);
    const [up, listed] = [await starting, await callTool("list_programs")];
    const stopping = callTool("stop_program", { name: "api #2" });
    await settle();
    started[0].end(143);

    expect([up, listed, await stopping]).toEqual([
      "api #2 is running",
      "api: server, idle, port 8100, runs: make watch\napi #2: server, running, port 8102, runs: make watch",
      "api #2 is stopped",
    ]);
  });

  it("say a program is not running when it is asked to stop one that is not", async () => {
    expect(await buildTools().callTool("stop_program", { name: "worker" })).toBe(
      "worker is not running",
    );
  });

  it("list a program running on an older definition than its file's as one, saying a restart takes the file's", async () => {
    const { callTool, programs, file } = buildTools({ servers: [worker], jobs: [] });
    await callTool("start_program", { name: "worker" });
    file.saved.push({ servers: [{ ...worker, command: ["make", "work-fast"] }], jobs: [] });
    programs.reload();

    expect(await callTool("list_programs")).toBe(
      "worker: server, running an older definition (restart it to use the file's), runs: make work",
    );
  });

  it("list each program with what it is, how it is doing, its port and what it runs", async () => {
    const { callTool, openPorts } = buildTools();
    openPorts.add(8100);
    await callTool("start_program", { name: "worker" });

    expect(await callTool("list_programs")).toBe(
      [
        "api: server, runs elsewhere, port 8100, runs: make watch",
        "worker: server, running, runs: make work",
        "migrate: job, idle, runs: make migrate",
      ].join("\n"),
    );
  });

  it("start a server and answer once its port answers, or with how it failed and what it printed", async () => {
    const { callTool, openPorts, started } = buildTools({ servers: [api], jobs: [] });

    const starting = callTool("start_program", { name: "api" });
    await settle();
    openPorts.add(8100);
    await vi.advanceTimersByTimeAsync(1000);
    const up = await starting;
    openPorts.delete(8100);
    const again = callTool("start_program", { name: "api" });
    await settle();
    started[0].end(143);
    await settle();
    started[1].print("ImportError: app\n");
    started[1].end(1);
    await vi.advanceTimersByTimeAsync(1000);

    expect([up, await again]).toEqual([
      "api is running",
      "api has failed. What it printed last:\nImportError: app",
    ]);
  });

  it("run a job to its end and answer with how it went", async () => {
    const { callTool, started } = buildTools();

    const running = callTool("start_program", { name: "migrate" });
    await settle();
    started[0].end(0);

    expect(await running).toBe("migrate passed");
  });

  it("stop a server and answer once it has ended", async () => {
    const { callTool, started } = buildTools();
    await callTool("start_program", { name: "worker" });

    const stopping = callTool("stop_program", { name: "worker" });
    await settle();
    started[0].end(143);

    expect(await stopping).toBe("worker is stopped");
  });

  it("read the last lines a program printed, as many as asked for, in plain text", async () => {
    const { callTool, started } = buildTools();
    await callTool("start_program", { name: "worker" });
    started[0].print("one\n\x1b[31mtwo\x1b[0m\nthree\n");

    expect([
      await callTool("read_program_logs", { name: "worker", lines: 2 }),
      await callTool("read_program_logs", { name: "migrate" }),
    ]).toEqual(["two\nthree", "migrate has printed nothing"]);
  });
});
