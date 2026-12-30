import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildScreenPause,
  launchInBackground,
  openInTerminal,
  type Terminal,
} from "../../cmd/agent/extensions/devloop/terminal.ts";
import { spyExec } from "./doubles.ts";

const lazygit = {
  name: "lazygit",
  command: ["lazygit"],
  tmux: "split" as const,
  runsIn: "terminal" as const,
};

function spyTerminal(overrides: Partial<Terminal> = {}) {
  const notes: string[] = [];
  const terminal: Terminal = {
    isInTmux: false,
    cwd: "/repo",
    exec: async () => ({ stdout: "", stderr: "", code: 0 }),
    hasProgram: async () => true,
    pauseScreen: (run) => run(),
    spawn: async () => ({ code: 0 }),
    launch: async () => ({}),
    notify: (message) => notes.push(message),
    ...overrides,
  };
  return { terminal, notes };
}

describe("a tool that opens its own window", () => {
  const smerge = {
    name: "smerge",
    command: ["smerge", "."],
    tmux: "split" as const,
    runsIn: "window" as const,
  };

  it.each([
    ["outside tmux", false],
    ["inside tmux", true],
  ])(
    "starts it in the background, never pausing the screen nor using tmux, %s",
    async (_where, isInTmux) => {
      const steps: string[] = [];
      const { terminal, notes } = spyTerminal({
        isInTmux,
        pauseScreen: async (run) => {
          steps.push("pause");
          return run();
        },
        exec: async (command) => {
          steps.push(command);
          return { stdout: "", stderr: "", code: 0 };
        },
        launch: async (command, args) => {
          steps.push([command, ...args].join(" "));
          return {};
        },
      });

      await openInTerminal(smerge, terminal);

      expect({ steps, notes }).toEqual({ steps: ["smerge ."], notes: [] });
    },
  );

  it("says why it could not start", async () => {
    const { terminal, notes } = spyTerminal({
      launch: async () => ({ error: new Error("spawn smerge ENOENT") }),
    });

    await openInTerminal(smerge, terminal);

    expect(notes).toEqual(["Couldn't start smerge: spawn smerge ENOENT"]);
  });
});

describe("a tool opened in the terminal", () => {
  it.each([
    [
      "cannot start",
      { error: new Error("spawn lazygit ENOENT") },
      "Couldn't start lazygit: spawn lazygit ENOENT",
    ],
    ["ends with a failure", { code: 1 }, "lazygit exited with 1"],
    [
      "is stopped from outside",
      { code: null, signal: "SIGKILL" },
      "lazygit was stopped by SIGKILL",
    ],
  ])("says so, by its name, when the tool %s", async (_how, ended, said) => {
    const { terminal, notes } = spyTerminal({ spawn: async () => ended });

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual([said]);
  });

  it("says nothing when the tool ends well", async () => {
    const { terminal, notes } = spyTerminal();

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual([]);
  });

  it("runs the configured command while pi's screen is paused, outside tmux, the agent free to work meanwhile", async () => {
    const steps: string[] = [];
    let endTool!: () => void;
    const { terminal } = spyTerminal({
      pauseScreen: async (run) => {
        steps.push("pause");
        const ended = await run();
        steps.push("resume");
        return ended;
      },
      spawn: (command, args) => {
        steps.push([command, ...args].join(" "));
        return new Promise((resolve) => {
          endTool = () => resolve({ code: 0 });
        });
      },
    });

    const opened = openInTerminal({ ...lazygit, command: ["lazygit", "-p", "."] }, terminal);
    await new Promise((soon) => setTimeout(soon, 0));
    steps.push("the agent did some work");
    endTool();
    await opened;

    expect(steps).toEqual(["pause", "lazygit -p .", "the agent did some work", "resume"]);
  });

  it("says the tool is not installed, inside tmux, instead of opening an empty pane", async () => {
    const { exec, calls } = spyExec();
    const { terminal, notes } = spyTerminal({
      isInTmux: true,
      exec,
      hasProgram: async () => false,
    });

    await openInTerminal(lazygit, terminal);

    expect({ notes, calls }).toEqual({
      notes: ["Couldn't start lazygit: it is not installed"],
      calls: [],
    });
  });

  it("says why when tmux won't open it", async () => {
    const { terminal, notes } = spyTerminal({
      isInTmux: true,
      exec: async () => ({ stdout: "", stderr: "no space for new pane\n", code: 1 }),
    });

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual(["Couldn't start lazygit: no space for new pane"]);
  });

  it("says tmux failed, with its exit code, when tmux says nothing about why", async () => {
    const { terminal, notes } = spyTerminal({
      isInTmux: true,
      exec: async () => ({ stdout: "", stderr: "", code: 1 }),
    });

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual(["Couldn't start lazygit: tmux exited with 1"]);
  });

  it("opens beside pi in tmux, in the project, as a split or a popup", async () => {
    const openInTmux = async (tmux: "split" | "popup") => {
      const { exec, calls } = spyExec();
      const { terminal } = spyTerminal({ isInTmux: true, exec });
      await openInTerminal({ ...lazygit, tmux }, terminal);
      return calls;
    };

    expect(await openInTmux("split")).toEqual([
      ["tmux", "split-window", "-h", "-c", "/repo", "lazygit"],
    ]);
    expect(await openInTmux("popup")).toEqual([
      ["tmux", "display-popup", "-E", "-w", "90%", "-h", "90%", "-d", "/repo", "lazygit"],
    ]);
  });
});

describe("the screen, handed to another program", () => {
  it("hands the terminal over while it runs, then takes it back and redraws everything", async () => {
    const steps: string[] = [];
    const tui = {
      stop: () => steps.push("stop"),
      start: () => steps.push("start"),
      requestRender: (force?: boolean) => steps.push(force ? "redraw all" : "redraw"),
    };
    const ui = {
      custom: (factory: (...args: unknown[]) => unknown) =>
        new Promise((resolve) => factory(tui, {}, {}, (value: unknown) => resolve(value))),
    };
    const ended = await buildScreenPause(ui as never)(async () => {
      steps.push("run");
      return { code: 1 };
    });

    expect({ steps, ended }).toEqual({
      steps: ["stop", "run", "start", "redraw all"],
      ended: { code: 1 },
    });
  });

  it("takes the terminal back all the same when what it ran blew up, and says what went wrong", async () => {
    const steps: string[] = [];
    const tui = {
      stop: () => steps.push("stop"),
      start: () => steps.push("start"),
      requestRender: (force?: boolean) => steps.push(force ? "redraw all" : "redraw"),
    };
    const ui = {
      custom: (factory: (...args: unknown[]) => unknown) =>
        new Promise((resolve) => factory(tui, {}, {}, (value: unknown) => resolve(value))),
    };

    const ended = await buildScreenPause(ui as never)(async () => {
      throw new Error("the command holds a character it may not");
    });

    expect({ steps, why: ended.error?.message }).toEqual({
      steps: ["stop", "start", "redraw all"],
      why: "the command holds a character it may not",
    });
  });
});

describe("a program started in the background", () => {
  it("says why a program could not start", async () => {
    const started = await launchInBackground("no-such-program-anywhere", [], tmpdir());

    expect(started.error?.message).toContain("ENOENT");
  });

  it("starts a program in the given folder and answers without waiting for it to end", async () => {
    const folder = mkdtempSync(join(tmpdir(), "git-app-"));

    const started = await launchInBackground("sh", ["-c", "sleep 0.2; pwd > opened-in"], folder);

    expect(started).toEqual({});
    expect(existsSync(join(folder, "opened-in"))).toBe(false);
    await vi.waitFor(() =>
      expect(readFileSync(join(folder, "opened-in"), "utf8")).toContain("git-app-"),
    );
  });
});
