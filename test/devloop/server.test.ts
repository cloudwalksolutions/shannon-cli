import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerDefinition } from "../../cmd/agent/extensions/devloop/programs.ts";
import { Server } from "../../cmd/agent/extensions/devloop/server.ts";

type Running = {
  command: string[];
  cwd?: string;
  env?: Record<string, string>;
  signal: AbortSignal;
  print(output: string): void;
  end(ended: { code: number; signal?: string }): void;
};

const api = { name: "api", command: ["make", "watch"], cwd: "src/api", port: 8100 };
const worker = { name: "worker", command: ["make", "work"] };
const db = { name: "db", command: ["make", "db-up"], stop: ["make", "db-down"], port: 5532 };

function buildServer(definition: ServerDefinition, port = { isOpen: false }, instance = 0) {
  const started: Running[] = [];
  const crashes: string[] = [];
  const asked: number[] = [];
  const server = new Server(
    definition,
    {
      run: (command, { cwd, env, signal, onOutput }) =>
        new Promise((end) => started.push({ command, cwd, env, signal, print: onOutput, end })),
      isPortOpen: async (checkedPort) => {
        asked.push(checkedPort);
        return port.isOpen;
      },
      onChange: () => {},
      onCrash: (report) => crashes.push(report),
    },
    instance,
  );
  return { server, started, crashes, port, asked };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

async function startServer(definition: ServerDefinition = api) {
  const given = buildServer(definition);
  void given.server.start();
  await settle();
  given.port.isOpen = true;
  await vi.advanceTimersByTimeAsync(1000);
  return given;
}

describe("a server", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is not started when its port already answers: it is running elsewhere, and is not ours to stop", async () => {
    const { server, started } = buildServer(api, { isOpen: true });

    await server.start();
    const afterStart = server.status;
    await server.stop();

    expect({ afterStart, afterStop: server.status, started }).toEqual({
      afterStart: "elsewhere",
      afterStop: "elsewhere",
      started: [],
    });
  });

  it("has failed, and says how, when its command ends before its port ever answers", async () => {
    const { server, started, crashes } = buildServer(api);
    void server.start();
    await settle();
    started[0].print("Traceback\nImportError: no module named app\n");

    started[0].end({ code: 1 });
    await settle();

    expect({ status: server.status, crashes }).toEqual({
      status: "fail",
      crashes: [
        "Server api stopped by itself: make watch exited with 1\n\nTraceback\nImportError: no module named app",
      ],
    });
  });

  it("has failed when its command ends by itself once up, even with no error", async () => {
    const { server, started, crashes } = await startServer();

    started[0].end({ code: 0 });
    await settle();

    expect({ status: server.status, crashes }).toEqual({
      status: "fail",
      crashes: ["Server api stopped by itself: make watch exited with 0\n\n"],
    });
  });

  it("is starting, in its folder, until its port answers, and running from then", async () => {
    const { server, started, port } = buildServer(api);

    void server.start();
    await vi.advanceTimersByTimeAsync(2000);
    const beforeItAnswers = server.status;
    port.isOpen = true;
    await vi.advanceTimersByTimeAsync(1000);

    expect({
      beforeItAnswers,
      onceItAnswers: server.status,
      ran: [started[0].command, started[0].cwd],
    }).toEqual({
      beforeItAnswers: "starting",
      onceItAnswers: "running",
      ran: [["make", "watch"], "src/api"],
    });
  });

  it("is started with its port in PORT, and with no PORT when it names no port", async () => {
    const [withAPort, withNone] = [buildServer(api), buildServer(worker)];

    void withAPort.server.start();
    void withNone.server.start();
    await settle();

    expect([withAPort.started[0].env, withNone.started[0].env]).toEqual([
      { PORT: "8100" },
      undefined,
    ]);
  });

  it("is, as copy 1, named after its number and on the port one above the written one, the definition staying as written", async () => {
    const { server: copy, started, asked } = buildServer(api, { isOpen: false }, 1);

    void copy.start();
    await settle();

    expect({ name: copy.name, port: copy.port, env: started[0].env, asked: asked[0] }).toEqual({
      name: "api #1",
      port: 8101,
      env: { PORT: "8101" },
      asked: 8101,
    });
    expect(copy.toDefinition()).toBe(api);
  });

  it("is running as soon as it is started when it names no port", async () => {
    const { server } = buildServer(worker);

    void server.start();
    await settle();

    expect(server.status).toBe("running");
  });

  it("starts its command once however often it is started while it is up", async () => {
    const { server, started } = await startServer();

    await server.start();

    expect(started).toHaveLength(1);
  });

  it("is stopping, its command told to stop, until that command has ended, and stopped from then with no failure said", async () => {
    const { server, started, crashes } = await startServer();

    void server.stop();
    const whileItEnds = { status: server.status, told: started[0].signal.aborted };
    started[0].end({ code: 143, signal: "SIGTERM" });
    await settle();

    expect({ whileItEnds, after: server.status, crashes }).toEqual({
      whileItEnds: { status: "stopping", told: true },
      after: "stopped",
      crashes: [],
    });
  });

  it("starts again only once what was running has ended, when it is restarted", async () => {
    const { server, started, port } = await startServer();

    void server.restart();
    await settle();
    const startedWhileTheOldOneEnds = started.length;
    port.isOpen = false;
    started[0].end({ code: 143 });
    await settle();

    expect({
      startedWhileTheOldOneEnds,
      startedOnceItEnded: started.length,
      status: server.status,
    }).toEqual({
      startedWhileTheOldOneEnds: 1,
      startedOnceItEnded: 2,
      status: "starting",
    });
  });

  it("holds what it has printed so far, and tells whoever watches until they stop watching", async () => {
    const { server, started } = await startServer();
    const seen: string[] = [];

    const stopWatching = server.watchOutput((output) => seen.push(output));
    started[0].print("listening on 8100\n");
    stopWatching();
    started[0].print("listening on 8100\nGET /health 200\n");

    expect({ seen, output: server.readOutput() }).toEqual({
      seen: ["listening on 8100\n"],
      output: "listening on 8100\nGET /health 200\n",
    });
  });

  it("reports its state, command and output", async () => {
    const { server, started, port } = buildServer(api);
    const beforeStarting = server.buildReport();

    void server.start();
    port.isOpen = true;
    await vi.advanceTimersByTimeAsync(1000);
    started[0].print("listening on 8100\n");

    expect([beforeStarting, server.buildReport()]).toEqual([
      "Server api has not started: make watch",
      "Server api is running: make watch\n\nlistening on 8100",
    ]);
  });

  it("reports running elsewhere when its port answers", async () => {
    const { server } = buildServer(api, { isOpen: true });

    await server.checkPort();

    expect(server.buildReport()).toBe("Server api is running elsewhere: make watch");
  });

  it("is found running elsewhere when its port answers before it was ever started, and idle again once it does not", async () => {
    const { server, port } = buildServer(api, { isOpen: true });

    await server.checkPort();
    const whileItAnswers = server.status;
    port.isOpen = false;
    await server.checkPort();

    expect([whileItAnswers, server.status]).toEqual(["elsewhere", "idle"]);
  });
});

describe("a server whose command returns once it is up, and which has a command to stop it", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const dbWithLogs = { ...db, logs: ["make", "db-logs"] };

  async function startDetachedServer(definition: ServerDefinition = db) {
    const given = buildServer(definition);
    void given.server.start();
    await settle();
    given.started[0].print("Postgres created on :5532\n");
    given.started[0].end({ code: 0 });
    given.port.isOpen = true;
    await vi.advanceTimersByTimeAsync(1000);
    return given;
  }

  it("has failed, and says how, when the command that starts it fails", async () => {
    const { server, started, crashes } = buildServer(db);
    void server.start();
    await settle();
    started[0].print("docker: command not found\n");

    started[0].end({ code: 127 });
    await settle();

    expect({ status: server.status, crashes }).toEqual({
      status: "fail",
      crashes: [
        "Server db could not start: make db-up exited with 127\n\ndocker: command not found",
      ],
    });
  });

  it("is starting while the command that starts it runs and until its port answers, then running", async () => {
    const { server, started, port } = buildServer(db);
    void server.start();
    await settle();
    const whileItsCommandRuns = server.status;

    started[0].end({ code: 0 });
    await vi.advanceTimersByTimeAsync(1000);
    const beforeItAnswers = server.status;
    port.isOpen = true;
    await vi.advanceTimersByTimeAsync(1000);

    expect([whileItsCommandRuns, beforeItAnswers, server.status]).toEqual([
      "starting",
      "starting",
      "running",
    ]);
  });

  it("runs its logs command once it is up, what that prints following what starting it printed, and stays up when that command ends", async () => {
    const { server, started, crashes } = await startDetachedServer(dbWithLogs);

    started[1].print("LOG: database system is ready\n");
    started[1].end({ code: 1 });
    await settle();

    expect({
      ran: started[1].command,
      output: server.readOutput(),
      status: server.status,
      crashes,
    }).toEqual({
      ran: ["make", "db-logs"],
      output: "Postgres created on :5532\nLOG: database system is ready\n",
      status: "running",
      crashes: [],
    });
  });

  it("has its logs command told to stop, and ended, before the command that stops it runs", async () => {
    const { server, started } = await startDetachedServer(dbWithLogs);
    started[1].print("LOG: ready\n");

    void server.stop();
    await settle();
    const whileItsLogsEnd = { told: started[1].signal.aborted, ran: started.length };
    started[1].end({ code: 143, signal: "SIGTERM" });
    await settle();
    started[2]?.print("Postgres removed\n");
    started[2]?.end({ code: 0 });
    await settle();

    expect({
      whileItsLogsEnd,
      ranToStop: started[2]?.command,
      output: server.readOutput(),
    }).toEqual({
      whileItsLogsEnd: { told: true, ran: 2 },
      ranToStop: ["make", "db-down"],
      output: "Postgres created on :5532\nLOG: ready\nPostgres removed\n",
    });
  });

  it("is stopped by its own command, what that prints following what starting it printed", async () => {
    const { server, started } = await startDetachedServer();

    void server.stop();
    await settle();
    const whileItStops = server.status;
    started[1].print("Postgres removed\n");
    started[1].end({ code: 0 });
    await settle();

    expect({
      whileItStops,
      after: server.status,
      ran: started[1].command,
      output: server.readOutput(),
    }).toEqual({
      whileItStops: "stopping",
      after: "stopped",
      ran: ["make", "db-down"],
      output: "Postgres created on :5532\nPostgres removed\n",
    });
  });

  it("has failed when the command that stops it fails", async () => {
    const { server, started } = await startDetachedServer();

    void server.stop();
    await settle();
    started[1].end({ code: 1 });
    await settle();

    expect(server.status).toBe("fail");
  });

  it("says what its logs printed last, and tells its logs command to stop, when it is found no longer answering", async () => {
    const { server, started, crashes, port } = await startDetachedServer(dbWithLogs);
    started[1].print("FATAL: out of disk\n");

    port.isOpen = false;
    await server.checkPort();

    expect({ crashes, logsToldToStop: started[1].signal.aborted }).toEqual({
      crashes: [
        "Server db stopped by itself: it no longer answers on port 5532\n\nPostgres created on :5532\nFATAL: out of disk",
      ],
      logsToldToStop: true,
    });
  });

  it("has failed, and says so, when it is found no longer answering on its port", async () => {
    const { server, crashes, port } = await startDetachedServer();

    port.isOpen = false;
    await server.checkPort();

    expect({ status: server.status, crashes }).toEqual({
      status: "fail",
      crashes: [
        "Server db stopped by itself: it no longer answers on port 5532\n\nPostgres created on :5532",
      ],
    });
  });
});
