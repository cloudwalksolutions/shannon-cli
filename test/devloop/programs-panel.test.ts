import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROGRAMS_KEYS } from "../../cmd/agent/extensions/devloop/programs-panel.ts";
import { TELLING_MARK } from "../../cmd/agent/extensions/devloop/status-row.ts";
import {
  decliningPrompts,
  idle,
  press,
  pressAndSettle,
  spyTellingPrompts,
  stubPrompts,
} from "./doubles.ts";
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
    const { panel, started, openPorts: ports } = openPrograms({ programs: all });
    ports.add(8100);

    panel.refresh();
    await settle();
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    await pressAndSettle(panel, PROGRAMS_KEYS.stop);

    expect({ row: panel.render(24, idle)[0], started }).toEqual({
      row: "◌ api     runs elsewhere",
      started: [],
    });
  });

  it("marks a running program whose file has changed since it started as running an older definition", async () => {
    const { panel, programs, file } = openPrograms({ programs: { servers: [api], jobs: [] } });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    file.saved.push({ servers: [{ ...api, port: 10000 }], jobs: [] });

    programs.reload();

    expect(panel.render(30, idle)).toEqual(["⠋ api     server :8100 · older"]);
  });

  it("starts the chosen server, spinning until its port answers, then up, and counts it in its summary", async () => {
    const { panel, openPorts: ports } = openPrograms({ programs: all });
    const seen = () => ({
      row: panel.render(24, idle)[0],
      busy: panel.isBusy(),
      summary: panel.summary(),
    });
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
    const { panel, started } = openPrograms({
      programs: { servers: [{ ...api, port: undefined }], jobs: [] },
    });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);

    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[0].end(143);
    await settle();
    const startedAgain = started.length;
    await pressAndSettle(panel, PROGRAMS_KEYS.stop);
    started[1].end(143);
    await settle();

    expect({
      startedAgain,
      toldTheSecond: started[1].signal?.aborted,
      row: panel.render(24, idle)[0],
    }).toEqual({
      startedAgain: 2,
      toldTheSecond: true,
      row: "■ api             server",
    });
  });

  it("tells the agent when a marked server crashes, until T unmarks it", async () => {
    const { panel, started, told, remembered } = openPrograms({
      programs: { servers: [db], jobs: [migrate] },
      isTellingByDefault: true,
    });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);

    started[0].end(2);
    await settle();
    press(panel, PROGRAMS_KEYS.autoTell);
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[1].end(2);
    panel.move(1);
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[2].end(1);
    await settle();

    expect({ told, remembered, summary: panel.summary() }).toEqual({
      told: [
        "Server db could not start: make db-up exited with 2\n\n",
        expect.stringContaining(migrate.name),
      ],
      remembered: [[db.name, false]],
      summary: "Programs 2✗",
    });
  });

  it("marks the chosen program with T", () => {
    const { panel } = openPrograms({ programs: { servers: [db], jobs: [migrate] } });

    press(panel, PROGRAMS_KEYS.autoTell);

    expect(panel.render(30, idle).map((row) => row.includes(TELLING_MARK))).toEqual([true, false]);
  });

  it("tells the agent about the chosen program with t", async () => {
    const { prompts, asked } = spyTellingPrompts("why is it down?");
    const { panel, told } = openPrograms({ programs: { servers: [db], jobs: [] }, prompts });

    await pressAndSettle(panel, PROGRAMS_KEYS.tellAgent);

    expect({ asked, told }).toEqual({
      asked: ["Server db has not started: make db-up"],
      told: ["why is it down?\n\nServer db has not started: make db-up"],
    });
  });

  it("tells the agent a program's output with t", async () => {
    const { panel, started, told, tellFromView } = openPrograms({
      programs: { servers: [db], jobs: [] },
      prompts: spyTellingPrompts().prompts,
    });
    const report = "db output:\nport 5432 in use";
    await pressAndSettle(panel, PROGRAMS_KEYS.run);
    started[0].print("port 5432 in use\n");
    press(panel, PROGRAMS_KEYS.output);

    tellFromView(report);
    await settle();

    expect(told).toEqual([report]);
  });

  it.each([
    ["empty", ""],
    ["unchanged", db.name],
  ])("saves nothing when the new program name is %s", async (_how, answer) => {
    const { panel, file } = openPrograms({
      programs: { servers: [db], jobs: [] },
      prompts: stubPrompts(answer),
    });

    await pressAndSettle(panel, PROGRAMS_KEYS.rename);

    expect(file.saved).toEqual([]);
  });

  it("renames the chosen program, keeping the rest", async () => {
    const { panel, file } = openPrograms({
      programs: { servers: [db], jobs: [migrate] },
      prompts: stubPrompts("database"),
    });

    await pressAndSettle(panel, PROGRAMS_KEYS.rename);

    expect(file.saved.at(-1)).toEqual({ servers: [{ ...db, name: "database" }], jobs: [migrate] });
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
    const { panel, started, shown, closeOutput } = openPrograms({
      programs: { servers: [db], jobs: [] },
    });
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
    [
      "a name already taken",
      ["job", "api", "make api", ""],
      "There is already a program called api",
    ],
  ])("says why it adds nothing when what is typed is %s", async (_what, typed, said) => {
    const { panel, file } = openPrograms({ programs: all, prompts: stubPrompts(...typed) });

    await pressAndSettle(panel, PROGRAMS_KEYS.add);

    expect({ said: panel.render(50, idle).at(-1), saved: file.saved }).toEqual({ said, saved: [] });
  });

  it.each([
    [
      "a server that names no port",
      1,
      "1",
      "db names no port, so a copy would be the same program",
    ],
    [
      "a number that is no number",
      0,
      "two",
      "The instance number must be a whole number from 1 up",
    ],
  ])("says why it starts no copy of %s", async (_what, row, typed, said) => {
    const { panel, started } = openPrograms({ programs: all, prompts: stubPrompts(typed) });
    panel.move(row);

    await pressAndSettle(panel, PROGRAMS_KEYS.copy);

    expect({ said: panel.render(60, idle).at(-1), started }).toEqual({ said, started: [] });
  });

  it.each([
    ["a server that names no port", 1, "db names no port to open"],
    ["a job", 2, "migrate names no port to open"],
    ["a server that is not up", 0, "Start api first"],
  ])("says why it opens no browser on %s", async (_what, row, said) => {
    const { panel, opened } = openPrograms({ programs: all });
    panel.move(row);

    await pressAndSettle(panel, PROGRAMS_KEYS.open);

    expect({ said: panel.render(60, idle).at(-1), opened }).toEqual({ said, opened: [] });
  });

  it("opens a copy that is up in the browser on its own port, and one that runs elsewhere on its own, saying why when the browser will not open", async () => {
    const browserFails = "Couldn't open the browser: no display";
    const {
      panel,
      opened,
      openPorts: ports,
    } = openPrograms({ programs: all, prompts: stubPrompts("1"), browserFails });
    ports.add(8100);
    panel.refresh();
    await settle();
    await pressAndSettle(panel, PROGRAMS_KEYS.open);
    await pressAndSettle(panel, PROGRAMS_KEYS.copy);
    ports.add(8101);
    await vi.advanceTimersByTimeAsync(1000);
    panel.render(60, idle);
    panel.move(1);

    await pressAndSettle(panel, PROGRAMS_KEYS.open);

    expect({ opened, said: panel.render(60, idle).at(-1) }).toEqual({
      opened: ["http://localhost:8100", "http://localhost:8101"],
      said: browserFails,
    });
  });

  it("starts another copy of the chosen server on the number typed, offering the lowest one not yet used", async () => {
    const offered: (string | undefined)[] = [];
    const acceptingPrompts = {
      ...decliningPrompts,
      askText: async (_question: string, initialText?: string) => {
        offered.push(initialText);
        return initialText;
      },
      confirm: async () => true,
    };
    const { panel, started } = openPrograms({ programs: all, prompts: acceptingPrompts });

    await pressAndSettle(panel, PROGRAMS_KEYS.copy);
    await pressAndSettle(panel, PROGRAMS_KEYS.copy);

    expect({ offered, rows: panel.render(24, idle).slice(0, 3), started: started.length }).toEqual({
      offered: ["1", "2"],
      rows: ["· api       server :8100", "⠋ api #1    server :8101", "⠋ api #2    server :8102"],
      started: 2,
    });
  });

  it("sends an edit of a copy to its server without asking anything, and takes a stopped copy off the list when it is removed", async () => {
    const asked: string[] = [];
    const prompts = {
      ...decliningPrompts,
      askText: async (question: string, initialText?: string) => {
        asked.push(question);
        return initialText;
      },
      confirm: async () => true,
    };
    const { panel, started, file } = openPrograms({ programs: all, prompts });
    await pressAndSettle(panel, PROGRAMS_KEYS.copy);
    panel.render(24, idle);
    panel.move(1);

    await pressAndSettle(panel, PROGRAMS_KEYS.edit);
    const saidOnEdit = panel.render(24, idle).at(-1);
    await pressAndSettle(panel, PROGRAMS_KEYS.stop);
    started[0].end(143);
    await settle();
    await pressAndSettle(panel, PROGRAMS_KEYS.remove);

    expect({
      saidOnEdit,
      asked,
      rows: panel.render(24, idle).slice(0, 2),
      saved: file.saved,
    }).toEqual({
      saidOnEdit: "Edit api instead",
      asked: ["Instance number for another api"],
      rows: ["· api       server :8100", "· db              server"],
      saved: [],
    });
  });

  it("adds a server from its name, command, folder, port and the command that stops it, its logs command only when it has one to stop it, and a job from the first three", async () => {
    const stoppedByACommand = [
      "server",
      "cache",
      "make up",
      "src/api",
      "6479",
      "make down",
      "make logs",
    ];
    const stoppedWithItsProcess = ["server", "web", "yarn dev", "", "5273", ""];
    const aJob = ["job", "seed", "make seed", ""];
    const prompts = stubPrompts(...stoppedByACommand, ...stoppedWithItsProcess, ...aJob);
    const { panel, file } = openPrograms({ programs: { servers: [], jobs: [] }, prompts });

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
    const prompts = {
      ...decliningPrompts,
      askText: async (_question: string, initialText?: string) => {
        filledIn.push(initialText);
        return typed.shift();
      },
      confirm: async () => true,
    };
    const { panel, file } = openPrograms({
      programs: { servers: [api], jobs: [migrate] },
      prompts,
    });

    await pressAndSettle(panel, PROGRAMS_KEYS.edit);
    panel.move(1);
    await pressAndSettle(panel, PROGRAMS_KEYS.remove);

    expect({ filledIn, saved: file.saved.at(-1) }).toEqual({
      filledIn: ["api", "make watch", "", "8100", ""],
      saved: { servers: [{ name: "api", command: ["make", "run"], cwd: "src/api" }], jobs: [] },
    });
  });

  it("stops everything it started when it is stopped", async () => {
    const { panel, started } = openPrograms({
      programs: { servers: [{ ...api, port: undefined }], jobs: [] },
    });
    await pressAndSettle(panel, PROGRAMS_KEYS.run);

    panel.close();

    expect(started[0].signal?.aborted).toBe(true);
  });
});
