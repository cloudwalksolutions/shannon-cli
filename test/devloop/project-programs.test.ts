import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProgramDefinitions } from "../../cmd/agent/extensions/devloop/programs.ts";
import { ProjectPrograms } from "../../cmd/agent/extensions/devloop/project-programs.ts";
import { fakeProgramsFile, spyReports } from "./panels.ts";

type Running = {
  command: string[];
  env?: Record<string, string>;
  signal?: AbortSignal;
  end(ended: { code: number; stdout?: string }): void;
};

const api = { name: "api", command: ["make", "watch"] };
const db = { name: "db", command: ["make", "db-up"], stop: ["make", "db-down"] };
const migrate = { name: "migrate", command: ["make", "migrate"] };
const web = { name: "web", command: ["yarn", "dev"], port: 5273 };

function buildPrograms(...given: [(ProgramDefinitions | undefined)?]) {
  const definitions = given.length ? given[0] : { servers: [api, db], jobs: [migrate] };
  const started: Running[] = [];
  const { reports, told } = spyReports();
  const openPorts = new Set<number>();
  const file = fakeProgramsFile(definitions);
  const changes = { count: 0 };
  const programs = new ProjectPrograms(definitions, {
    exec: (command, args, { signal, env } = {}) =>
      new Promise((resolve) =>
        started.push({
          command: [command, ...args],
          env,
          signal,
          end: ({ code, stdout = "" }) => resolve({ stdout, stderr: "", code }),
        }),
      ),
    isPortOpen: async (port) => openPorts.has(port),
    reports,
    redraw: () => changes.count++,
    file,
  });
  const findProgram = (name: string) => {
    const program = programs.find(name);
    if (!program) throw new Error(`no program called ${name}`);
    return program;
  };
  const statuses = () =>
    Object.fromEntries((programs.all ?? []).map((program) => [program.name, program.status]));
  return { programs, findProgram, statuses, started, told, openPorts, file, changes };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("a project's programs", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("are not listed at all while the project has no file saying how it runs", () => {
    expect(buildPrograms(undefined).programs.all).toBeUndefined();
  });

  it("tell the agent when a server crashes or a job finishes", async () => {
    const { programs, findProgram, started, told } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    await settle();
    void programs.startOrRestart(findProgram("migrate"));
    await settle();

    started[0].end({ code: 1 });
    started[1].end({ code: 2, stdout: "relation exists\n" });
    await settle();
    void programs.startOrRestart(findProgram("migrate"));
    await settle();
    started[2].end({ code: 0 });
    await settle();

    expect(told).toEqual([
      "Server api stopped by itself: make watch exited with 1\n\n",
      "Job migrate failed: make migrate exited with 2\n\nrelation exists",
      "Job migrate passed: make migrate exited with 0\n\n",
    ]);
  });

  it.each([
    [
      "a server that names no port",
      "api",
      1,
      "api names no port, so a copy would be the same program",
    ],
    ["a job", "migrate", 1, "migrate names no port, so a copy would be the same program"],
    ["a server numbered 0", "web", 0, "The instance number must be a whole number from 1 up"],
    [
      "a server numbered with a fraction",
      "web",
      1.5,
      "The instance number must be a whole number from 1 up",
    ],
    [
      "a server past the last port",
      "web",
      60263,
      "Instance 60263 of web would be past the highest port, 65535",
    ],
  ])("refuse a copy of %s, listing none", (_what, name, instance, refusal) => {
    const { programs, findProgram } = buildPrograms({ servers: [api, web], jobs: [migrate] });

    expect({
      refused: programs.addCopy(findProgram(name), instance),
      listed: programs.all?.length,
    }).toEqual({
      refused: refusal,
      listed: 3,
    });
  });

  it("list a copy of a server right after it, one port up for each number, the same copy when its number is asked for again", async () => {
    const { programs, findProgram, started, statuses } = buildPrograms({
      servers: [web, api],
      jobs: [migrate],
    });

    const second = programs.addCopy(findProgram("web"), 2);
    const first = programs.addCopy(findProgram("web"), 1);
    const again = programs.addCopy(findProgram("web #1"), 2);
    void programs.startOrRestart(findProgram("web #2"));
    await settle();

    expect({
      same: again === second,
      first: typeof first,
      env: started[0].env,
      statuses: statuses(),
    }).toEqual({
      same: true,
      first: "object",
      env: { PORT: "5275" },
      statuses: {
        web: "idle",
        "web #1": "idle",
        "web #2": "starting",
        api: "idle",
        migrate: "idle",
      },
    });
  });

  it("refuse to change or remove a server while a copy of it is up, and drop its copies with it once none is", async () => {
    const { programs, findProgram, started, statuses } = buildPrograms({
      servers: [web],
      jobs: [],
    });
    programs.addCopy(findProgram("web"), 1);
    void programs.startOrRestart(findProgram("web #1"));
    await settle();

    const whileUp = [
      programs.change(findProgram("web"), { ...web, port: 3000 }),
      programs.remove(findProgram("web")),
    ];
    void programs.stop(findProgram("web #1"));
    started[0].end({ code: 143 });
    await settle();
    const changed = programs.change(findProgram("web"), { ...web, port: 3000 });

    expect({ whileUp, changed, statuses: statuses() }).toEqual({
      whileUp: ["Stop web #1 first", "Stop web #1 first"],
      changed: undefined,
      statuses: { web: "idle" },
    });
  });

  it("keep a server and its copy that is up when another session has taken the server out of the file since", async () => {
    const { programs, findProgram, file, statuses } = buildPrograms({ servers: [web], jobs: [] });
    programs.addCopy(findProgram("web"), 1);
    void programs.startOrRestart(findProgram("web #1"));
    await settle();
    file.saved.push({ servers: [], jobs: [] });

    programs.add("job", migrate);

    expect(statuses()).toEqual({ web: "idle", "web #1": "starting", migrate: "idle" });
  });

  it("stop the copies too when everything is stopped, and find which of them already run elsewhere", async () => {
    const { programs, findProgram, started, statuses, openPorts } = buildPrograms({
      servers: [web],
      jobs: [],
    });
    programs.addCopy(findProgram("web"), 1);
    programs.addCopy(findProgram("web"), 2);
    openPorts.add(5275);
    await programs.checkPorts();
    void programs.startOrRestart(findProgram("web #1"));
    await settle();
    const before = statuses();

    const stopped = programs.stopAll();
    started[0].end({ code: 143 });
    await stopped;

    expect([before, statuses()]).toEqual([
      { web: "idle", "web #1": "starting", "web #2": "elsewhere" },
      { web: "idle", "web #1": "stopped", "web #2": "elsewhere" },
    ]);
  });

  it("refuse to change a copy or to remove one that is up, and take one that is not out of the list, saving nothing", async () => {
    const { programs, findProgram, file, statuses } = buildPrograms({ servers: [web], jobs: [] });
    programs.addCopy(findProgram("web"), 1);
    programs.addCopy(findProgram("web"), 2);
    void programs.startOrRestart(findProgram("web #2"));
    await settle();

    const refused = [
      programs.change(findProgram("web #1"), { ...web, port: 3000 }),
      programs.remove(findProgram("web #2")),
    ];
    const removed = programs.remove(findProgram("web #1"));

    expect({ refused, removed, statuses: statuses(), saved: file.saved }).toEqual({
      refused: ["Edit web instead", "Stop web #2 first"],
      removed: undefined,
      statuses: { web: "idle", "web #2": "starting" },
      saved: [],
    });
  });

  it("start a server that names a port with that port in PORT", async () => {
    const { programs, findProgram, started } = buildPrograms({
      servers: [{ ...api, port: 8100 }],
      jobs: [],
    });

    void programs.startOrRestart(findProgram("api"));
    await settle();

    expect(started[0].env).toEqual({ PORT: "8100" });
  });

  it("restart a server that is already up when it is started again", async () => {
    const { programs, findProgram, started, statuses } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    await settle();

    void programs.startOrRestart(findProgram("api"));
    await settle();
    const told = started[0].signal?.aborted;
    started[0].end({ code: 143 });
    await settle();

    expect({ told, started: started.length, api: statuses().api }).toEqual({
      told: true,
      started: 2,
      api: "running",
    });
  });

  it("stop one program, and say whether any is still running", async () => {
    const { programs, findProgram, started } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    await settle();
    void programs.startOrRestart(findProgram("migrate"));
    await settle();
    const withBothUp = programs.isAnyRunning();

    void programs.stop(findProgram("api"));
    void programs.stop(findProgram("migrate"));
    started[0].end({ code: 143 });
    started[1].end({ code: 143 });
    await settle();

    expect({ withBothUp, afterBothStopped: programs.isAnyRunning() }).toEqual({
      withBothUp: true,
      afterBothStopped: false,
    });
  });

  it("are all stopped when everything is, each server that has one by its own command, and none is said to have failed", async () => {
    const { programs, findProgram, started, told, statuses } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    void programs.startOrRestart(findProgram("db"));
    await settle();
    started[1].end({ code: 0 });
    void programs.startOrRestart(findProgram("migrate"));
    await settle();

    const stopped = programs.stopAll();
    await settle();
    const ranToStop = started.at(-1)?.command;
    for (const running of started) running.end({ code: 0 });
    await stopped;

    expect({ ranToStop, statuses: statuses(), told }).toEqual({
      ranToStop: ["make", "db-down"],
      statuses: { api: "stopped", db: "stopped", migrate: "stopped" },
      told: [],
    });
  });

  it("find which servers already run elsewhere when they are checked", async () => {
    const { programs, statuses, openPorts } = buildPrograms({
      servers: [{ ...api, port: 8100 }, db],
      jobs: [],
    });
    openPorts.add(8100);

    await programs.checkPorts();

    expect(statuses()).toEqual({ api: "elsewhere", db: "idle" });
  });

  it.each([
    [
      "a server named as a job is",
      "server" as const,
      { ...migrate },
      "There is already a program called migrate",
    ],
    [
      "a job with nothing to run",
      "job" as const,
      { name: "seed", command: [] },
      "A program needs a command",
    ],
  ])("refuse %s, saving nothing", (_what, kind, definition, refusal) => {
    const { programs, file } = buildPrograms();

    expect({ refused: programs.add(kind, definition), saved: file.saved }).toEqual({
      refused: refusal,
      saved: [],
    });
  });

  it("take in a new server and a new job, saving each to the file, the ones already up staying up", async () => {
    const { programs, findProgram, file, statuses } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    await settle();
    const seed = { name: "seed", command: ["make", "seed"] };

    programs.add("server", web);
    programs.add("job", seed);

    expect({ saved: file.saved.at(-1), statuses: statuses() }).toEqual({
      saved: { servers: [api, db, web], jobs: [migrate, seed] },
      statuses: { api: "running", db: "idle", web: "idle", migrate: "idle", seed: "idle" },
    });
  });

  async function changeWhileRunning() {
    const built = buildPrograms({ servers: [web], jobs: [] });
    void built.programs.startOrRestart(built.findProgram("web"));
    await settle();
    built.file.saved.push({ servers: [{ ...web, port: 10000 }], jobs: [] });
    built.programs.reload();
    return built;
  }

  it("keep one row for a server running when its definition changed in the file, marked as running an older one", async () => {
    const { programs } = await changeWhileRunning();

    const rows = (programs.all ?? []).map(({ name, port, status, isOnOlderDefinition }) => ({
      name,
      port,
      status,
      isOnOlderDefinition,
    }));

    expect(rows).toEqual([
      { name: "web", port: 5273, status: "starting", isOnOlderDefinition: true },
    ]);
  });

  it("keep one row for a job running when its command changed in the file, and run the new command next time", async () => {
    const { programs, findProgram, file, started } = buildPrograms({
      servers: [],
      jobs: [migrate],
    });
    void programs.startOrRestart(findProgram("migrate"));
    await settle();
    file.saved.push({ servers: [], jobs: [{ ...migrate, command: ["make", "migrate-all"] }] });

    programs.reload();
    const whileRunning = (programs.all ?? []).map(({ name, isOnOlderDefinition }) => ({
      name,
      isOnOlderDefinition,
    }));
    started[0].end({ code: 0 });
    await settle();
    void programs.startOrRestart(findProgram("migrate"));
    await settle();

    expect({
      whileRunning,
      ranNext: started[1]?.command,
      isOnOlderDefinition: findProgram("migrate").isOnOlderDefinition,
    }).toEqual({
      whileRunning: [{ name: "migrate", isOnOlderDefinition: true }],
      ranNext: ["make", "migrate-all"],
      isOnOlderDefinition: false,
    });
  });

  it("restart a server running an older definition on the one in the file", async () => {
    const { programs, findProgram, started } = await changeWhileRunning();

    void programs.startOrRestart(findProgram("web"));
    started[0].end({ code: 143 });
    await settle();

    expect({
      port: findProgram("web").port,
      isOnOlderDefinition: findProgram("web").isOnOlderDefinition,
    }).toEqual({
      port: 10000,
      isOnOlderDefinition: false,
    });
  });

  it("take in what was written to the file since when they are reloaded, the ones already up staying up, and redraw", async () => {
    const { programs, findProgram, file, statuses, changes } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    await settle();
    file.saved.push({ servers: [web], jobs: [migrate] });
    const before = changes.count;

    programs.reload();

    expect({
      statuses: statuses(),
      redrawn: changes.count > before,
      saved: file.saved.length,
    }).toEqual({
      statuses: { web: "idle", api: "running", migrate: "idle" },
      redrawn: true,
      saved: 1,
    });
  });

  it("take in what another session saved to the file since, when one is added", () => {
    const { programs, file } = buildPrograms();
    file.saved.push({
      servers: [api],
      jobs: [migrate, { name: "seed", command: ["make", "seed"] }],
    });

    programs.add("server", { name: "web", command: ["yarn", "dev"] });

    expect(file.saved.at(-1)).toEqual({
      servers: [api, { name: "web", command: ["yarn", "dev"] }],
      jobs: [migrate, { name: "seed", command: ["make", "seed"] }],
    });
  });

  it("refuse to change or remove a program that is running, and do both once it is not", async () => {
    const { programs, findProgram, started, file } = buildPrograms();
    void programs.startOrRestart(findProgram("api"));
    await settle();
    const quicker = { name: "api", command: ["make", "run"] };

    const whileUp = [
      programs.change(findProgram("api"), quicker),
      programs.remove(findProgram("api")),
    ];
    void programs.stop(findProgram("api"));
    started[0].end({ code: 143 });
    await settle();
    const changed = programs.change(findProgram("api"), quicker);
    const removed = programs.remove(findProgram("db"));

    expect({ whileUp, changed, removed, saved: file.saved.at(-1) }).toEqual({
      whileUp: ["Stop api first", "Stop api first"],
      changed: undefined,
      removed: undefined,
      saved: { servers: [quicker], jobs: [migrate] },
    });
  });
});
