import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROGRAMS_KEYS } from "../../cmd/agent/extensions/devloop/programs-panel.ts";
import { answering, idle, press, pressAndSettle } from "./doubles.ts";
import { openPrograms } from "./panels.ts";

const api = { name: "api", command: ["make", "watch"], port: 8100 };
const db = { name: "db", command: ["make", "db-up"], stop: ["make", "db-down"] };
const migrate = { name: "migrate", command: ["make", "migrate"] };
const all = { servers: [api, db], jobs: [migrate] };

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("the programs panel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("says where to list the project's programs while it has no such file, and sums up nothing", () => {
    const { panel } = openPrograms({ programs: undefined });

    expect({ rows: panel.render(50, idle), summary: panel.summary() }).toEqual({
      rows: ["No programs: add .shannon/programs.yaml"],
      summary: undefined,
    });
  });

  it("lists each server with its port and each job, what the chosen one would run showing while it holds the keyboard", () => {
    const { panel } = openPrograms({ programs: all });

    expect(panel.render(24, { ...idle, focused: true })).toEqual([
      "· api       server :8100",
      "· db              server",
      "· migrate            job",
      "make watch",
    ]);
  });

  it("marks a server whose port already answers as running elsewhere, and neither starts nor stops it", async () => {
    const { panel, started, answering: ports } = openPrograms({ programs: all });
    ports.add(8100);

    panel.reload();
    await settle();
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    await pressAndSettle(panel, PROGRAMS_KEYS.stop);

    expect({ row: panel.render(24, idle)[0], started }).toEqual({ row: "◌ api     runs elsewhere", started: [] });
  });

  it("starts the chosen server, spinning until its port answers, then up, and counts it in its summary", async () => {
    const { panel, answering: ports } = openPrograms({ programs: all });
    const seen = () => ({ row: panel.render(24, idle)[0], busy: panel.busy(), summary: panel.summary() });
    const before = seen();

    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    const whileStarting = seen();
    ports.add(8100);
    await vi.advanceTimersByTimeAsync(1000);

    expect([before, whileStarting, seen()]).toEqual([
      { row: "· api       server :8100", busy: false, summary: "Programs ·" },
      { row: "⠋ api       server :8100", busy: true, summary: "Programs ⠋ 1 starting" },
      { row: "● api       server :8100", busy: false, summary: "Programs 1 up" },
    ]);
  });

  it("restarts a server that is up when it is started again, and stops it with x", async () => {
    const { panel, started } = openPrograms({ programs: { servers: [{ ...api, port: undefined }], jobs: [] } });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);

    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[0].end(143);
    await settle();
    const startedAgain = started.length;
    await pressAndSettle(panel, PROGRAMS_KEYS.stop);
    started[1].end(143);
    await settle();

    expect({ startedAgain, toldTheSecond: started[1].signal?.aborted, row: panel.render(24, idle)[0] }).toEqual({
      startedAgain: 2,
      toldTheSecond: true,
      row: "■ api             server",
    });
  });

  it("tells the agent when a server stops by itself, marks it failed, and stops telling once that is turned off", async () => {
    const { panel, started, told, remembered } = openPrograms({ programs: { servers: [db], jobs: [migrate] } });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);

    started[0].end(2);
    await settle();
    const badge = panel.badge();
    press(panel, PROGRAMS_KEYS.tellAgent);
    panel.move(1);
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[1].end(1);
    await settle();

    expect({ badge, after: panel.badge(), told, remembered, summary: panel.summary() }).toEqual({
      badge: "1/2 · tells",
      after: "2/2 · quiet",
      told: ["Server db could not start: make db-up exited with 2\n\n"],
      remembered: [false],
      summary: "Programs 2✗",
    });
  });

  it("runs the chosen job to its end, timing it", async () => {
    const { panel, started } = openPrograms({ programs: { servers: [], jobs: [migrate] } });

    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    const whileRunning = panel.render(24, idle);
    started[0].end(0);
    await settle();

    expect([whileRunning, panel.render(24, idle)]).toEqual([
      ["⠋ migrate         job 0s"],
      ["✓ migrate       job 0.0s"],
    ]);
  });

  it("shows what the chosen program has printed, and keeps that up to date until the output is closed", async () => {
    const { panel, started, shown, closeOutput } = openPrograms({ programs: { servers: [db], jobs: [] } });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[0].print("pulling postgres\n");

    press(panel, PROGRAMS_KEYS.output);
    const atFirst = [...shown[0]];
    started[0].print("pulling postgres\ncreated\n");
    const onceMoreIsPrinted = shown[0][1];
    closeOutput();
    started[0].print("pulling postgres\ncreated\nready\n");

    expect({ atFirst, onceMoreIsPrinted, onceClosed: shown[0][1] }).toEqual({
      atFirst: ["db output", "pulling postgres\n"],
      onceMoreIsPrinted: "pulling postgres\ncreated\n",
      onceClosed: "pulling postgres\ncreated\n",
    });
  });

  it.each([
    ["neither a server nor a job", ["cron"], "Type server or job"],
    [
      "a port that is no port",
      ["server", "web", "yarn dev", "", "http", ""],
      "The port must be a number from 1 to 65535",
    ],
    [
      "a command whose quote never closes",
      ["job", "seed", "make 'seed", ""],
      "The command has a quote that is never closed",
    ],
    ["a name already taken", ["job", "api", "make api", ""], "There is already a program called api"],
  ])("says why it adds nothing when what is typed is %s", async (_what, typed, said) => {
    const { panel, file } = openPrograms({ programs: all, ask: answering(...typed) });

    await pressAndSettle(panel, PROGRAMS_KEYS.add);

    expect({ said: panel.render(50, idle).at(-1), saved: file.saved }).toEqual({ said, saved: [] });
  });

  it("adds a server from its name, command, folder, port and the command that stops it, its logs command only when it has one to stop it, and a job from the first three", async () => {
    const stoppedByACommand = ["server", "cache", "make up", "src/api", "6479", "make down", "make logs"];
    const stoppedWithItsProcess = ["server", "web", "yarn dev", "", "5273", ""];
    const aJob = ["job", "seed", "make seed", ""];
    const ask = answering(...stoppedByACommand, ...stoppedWithItsProcess, ...aJob);
    const { panel, file } = openPrograms({ programs: { servers: [], jobs: [] }, ask });

    await pressAndSettle(panel, PROGRAMS_KEYS.add);
    await pressAndSettle(panel, PROGRAMS_KEYS.add);
    await pressAndSettle(panel, PROGRAMS_KEYS.add);

    expect(file.saved.at(-1)).toEqual({
      servers: [
        {
          name: "cache",
          command: ["make", "up"],
          cwd: "src/api",
          port: 6479,
          stop: ["make", "down"],
          logs: ["make", "logs"],
        },
        { name: "web", command: ["yarn", "dev"], port: 5273 },
      ],
      jobs: [{ name: "seed", command: ["make", "seed"] }],
    });
  });

  it("changes the chosen server from what is typed over what it has now, and removes the chosen job once that is confirmed", async () => {
    const filledIn: (string | undefined)[] = [];
    const typed = ["api", "make run", "src/api", "", ""];
    const ask = {
      for: async (_question: string, now?: string) => {
        filledIn.push(now);
        return typed.shift();
      },
      whether: async () => true,
    };
    const { panel, file } = openPrograms({ programs: { servers: [api], jobs: [migrate] }, ask });

    await pressAndSettle(panel, PROGRAMS_KEYS.edit);
    panel.move(1);
    await pressAndSettle(panel, PROGRAMS_KEYS.remove);

    expect({ filledIn, saved: file.saved.at(-1) }).toEqual({
      filledIn: ["api", "make watch", "", "8100", ""],
      saved: { servers: [{ name: "api", command: ["make", "run"], cwd: "src/api" }], jobs: [] },
    });
  });

  it("stops everything it started when it is stopped", async () => {
    const { panel, started } = openPrograms({ programs: { servers: [{ ...api, port: undefined }], jobs: [] } });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);

    panel.stop();

    expect(started[0].signal?.aborted).toBe(true);
  });
});
