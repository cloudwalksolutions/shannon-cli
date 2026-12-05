import { describe, expect, it } from "vitest";
import { openInTerminal, pauseScreen, type Terminal } from "../../cmd/agent/extensions/devloop/terminal.ts";
import { spyExec } from "./doubles.ts";

const lazygit = { name: "lazygit", command: ["lazygit"], tmux: "split" as const };

function spyTerminal(overrides: Partial<Terminal> = {}) {
  const notes: string[] = [];
  const terminal: Terminal = {
    inTmux: false,
    cwd: "/repo",
    exec: async () => ({ stdout: "", stderr: "", code: 0 }),
    pause: async (run) => run(),
    spawn: () => undefined,
    notify: (message) => notes.push(message),
    ...overrides,
  };
  return { terminal, notes };
}

describe("openInTerminal", () => {
  it("says why when the tool can't start, by its name", async () => {
    const { terminal, notes } = spyTerminal({ spawn: () => new Error("spawn lazygit ENOENT") });

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual(["Couldn't start lazygit: spawn lazygit ENOENT"]);
  });

  it("runs the configured command while pi's screen is paused, outside tmux", async () => {
    const steps: string[] = [];
    const { terminal } = spyTerminal({
      pause: async (run) => {
        steps.push("pause");
        const error = run();
        steps.push("resume");
        return error;
      },
      spawn: (command, args) => {
        steps.push([command, ...args].join(" "));
        return undefined;
      },
    });

    await openInTerminal({ ...lazygit, command: ["lazygit", "-p", "."] }, terminal);

    expect(steps).toEqual(["pause", "lazygit -p .", "resume"]);
  });

  it("says why when tmux won't open it", async () => {
    const { terminal, notes } = spyTerminal({
      inTmux: true,
      exec: async () => ({ stdout: "", stderr: "no space for new pane\n", code: 1 }),
    });

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual(["Couldn't start lazygit: no space for new pane"]);
  });

  it("says tmux failed, with its exit code, when tmux says nothing about why", async () => {
    const { terminal, notes } = spyTerminal({
      inTmux: true,
      exec: async () => ({ stdout: "", stderr: "", code: 1 }),
    });

    await openInTerminal(lazygit, terminal);

    expect(notes).toEqual(["Couldn't start lazygit: tmux exited with 1"]);
  });

  it("opens beside pi in tmux, in the project, as a split or a popup", async () => {
    const opened = async (tmux: "split" | "popup") => {
      const { exec, calls } = spyExec();
      const { terminal } = spyTerminal({ inTmux: true, exec });
      await openInTerminal({ ...lazygit, tmux }, terminal);
      return calls;
    };

    expect(await opened("split")).toEqual([["tmux", "split-window", "-h", "-c", "/repo", "lazygit"]]);
    expect(await opened("popup")).toEqual([
      ["tmux", "display-popup", "-E", "-w", "90%", "-h", "90%", "-d", "/repo", "lazygit"],
    ]);
  });
});

describe("pauseScreen", () => {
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
    const failure = new Error("spawn lazygit ENOENT");

    const error = await pauseScreen(ui as never)(() => {
      steps.push("run");
      return failure;
    });

    expect(steps).toEqual(["stop", "run", "start", "redraw all"]);
    expect(error).toBe(failure);
  });
});
