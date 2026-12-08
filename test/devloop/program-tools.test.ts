import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildProgramTools } from "../../cmd/agent/extensions/devloop/program-tools.ts";
import type { ProgramDefinitions } from "../../cmd/agent/extensions/devloop/programs.ts";
import { openPrograms } from "./panels.ts";

const api = { name: "api", command: ["make", "watch"], port: 8100 };
const worker = { name: "worker", command: ["make", "work"] };
const migrate = { name: "migrate", command: ["make", "migrate"] };
const all = { servers: [api, worker], jobs: [migrate] };

function toolsOver(...written: [(ProgramDefinitions | undefined)?]) {
  const given = openPrograms({ programs: written.length ? written[0] : all });
  const tools = buildProgramTools(given.programs);
  const ask = (tool: string, params: object = {}) => {
    const asked = tools.find((each) => each.name === tool);
    if (!asked) throw new Error(`no tool called ${tool}`);
    return asked.answer(params as never);
  };
  return { ...given, ask };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("the tools the agent has for a project's programs", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("say there is nothing to list while the project has no file saying how it runs", async () => {
    expect(await toolsOver(undefined).ask("list_programs")).toBe(
      "This project has no .shannon/programs.yaml, so there are no programs to start.",
    );
  });

  it.each(["read_program_logs", "start_program", "stop_program"])(
    "name the programs there are when %s is asked about one there is not",
    async (tool) => {
      expect(await toolsOver().ask(tool, { name: "web" })).toBe(
        "There is no program called web. The programs are: api, worker, migrate",
      );
    },
  );

  it("neither start nor stop a server that already runs elsewhere, and say whose it is", async () => {
    const { ask, answering, started } = toolsOver();
    answering.add(8100);

    const answers = [await ask("start_program", { name: "api" }), await ask("stop_program", { name: "api" })];

    expect({ answers, started }).toEqual({
      answers: Array(2).fill(
        "api already runs outside Shannon: its port 8100 answers. It is the user's, so it was left alone.",
      ),
      started: [],
    });
  });

  it("say why there is no such copy when it is asked to start an instance of a program that cannot have one", async () => {
    const { ask, started } = toolsOver();

    const answer = await ask("start_program", { name: "worker", instance: 1 });

    expect({ answer, started }).toEqual({
      answer: "worker names no port, so a copy would be the same program",
      started: [],
    });
  });

  it("leave alone a copy whose port already answers, and say whose it is", async () => {
    const { ask, answering, started } = toolsOver();
    answering.add(8101);

    const answer = await ask("start_program", { name: "api", instance: 1 });

    expect({ answer, started }).toEqual({
      answer: "api #1 already runs outside Shannon: its port 8101 answers. It is the user's, so it was left alone.",
      started: [],
    });
  });

  it("start a copy of a server on the instance asked for, list it, and stop it by the name it is listed under", async () => {
    const { ask, answering, started } = toolsOver({ servers: [api], jobs: [] });

    const starting = ask("start_program", { name: "api", instance: 2 });
    await settle();
    answering.add(8102);
    await vi.advanceTimersByTimeAsync(1000);
    const [up, listed] = [await starting, await ask("list_programs")];
    const stopping = ask("stop_program", { name: "api #2" });
    await settle();
    started[0].end(143);

    expect([up, listed, await stopping]).toEqual([
      "api #2 is running",
      "api: server, idle, port 8100, runs: make watch\napi #2: server, running, port 8102, runs: make watch",
      "api #2 is stopped",
    ]);
  });

  it("say a program is not running when it is asked to stop one that is not", async () => {
    expect(await toolsOver().ask("stop_program", { name: "worker" })).toBe("worker is not running");
  });

  it("list each program with what it is, how it is doing, its port and what it runs", async () => {
    const { ask, answering } = toolsOver();
    answering.add(8100);
    await ask("start_program", { name: "worker" });

    expect(await ask("list_programs")).toBe(
      [
        "api: server, runs elsewhere, port 8100, runs: make watch",
        "worker: server, running, runs: make work",
        "migrate: job, idle, runs: make migrate",
      ].join("\n"),
    );
  });

  it("start a server and answer once its port answers, or with how it failed and what it printed", async () => {
    const { ask, answering, started } = toolsOver({ servers: [api], jobs: [] });

    const starting = ask("start_program", { name: "api" });
    await settle();
    answering.add(8100);
    await vi.advanceTimersByTimeAsync(1000);
    const up = await starting;
    answering.delete(8100);
    const again = ask("start_program", { name: "api" });
    await settle();
    started[0].end(143);
    await settle();
    started[1].print("ImportError: app\n");
    started[1].end(1);
    await vi.advanceTimersByTimeAsync(1000);

    expect([up, await again]).toEqual(["api is running", "api has failed. What it printed last:\nImportError: app"]);
  });

  it("run a job to its end and answer with how it went", async () => {
    const { ask, started } = toolsOver();

    const running = ask("start_program", { name: "migrate" });
    await settle();
    started[0].end(0);

    expect(await running).toBe("migrate passed");
  });

  it("stop a server and answer once it has ended", async () => {
    const { ask, started } = toolsOver();
    await ask("start_program", { name: "worker" });

    const stopping = ask("stop_program", { name: "worker" });
    await settle();
    started[0].end(143);

    expect(await stopping).toBe("worker is stopped");
  });

  it("read the last lines a program printed, as many as asked for, in plain text", async () => {
    const { ask, started } = toolsOver();
    await ask("start_program", { name: "worker" });
    started[0].print("one\n\x1b[31mtwo\x1b[0m\nthree\n");

    expect([
      await ask("read_program_logs", { name: "worker", lines: 2 }),
      await ask("read_program_logs", { name: "migrate" }),
    ]).toEqual(["two\nthree", "migrate has printed nothing"]);
  });
});
