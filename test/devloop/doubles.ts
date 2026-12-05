import type { Exec } from "../../cmd/agent/extensions/devloop/command.ts";
import type { DockUi } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { Paint } from "../../cmd/agent/extensions/devloop/frame.ts";
import type { Pr } from "../../cmd/agent/extensions/devloop/prs.ts";
import type { Run, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import type { Actions } from "../../cmd/agent/extensions/devloop/window.ts";

export const plain: Paint = { fg: (_token, text) => text, bg: (_token, text) => text };

export const tagged: Paint = { fg: (token, text) => `<${token}>${text}`, bg: (_token, text) => text };

export const selection: Paint = { fg: (_token, text) => text, bg: (_token, text) => `[${text}]` };

export const keybindings = { matches: (data: string, action: string) => data === action };

export const run = (name: string, status: Status = "pass", url = ""): Run => ({ id: name, name, url, status });

export const pr = (id: string, title = `t${id}`, branch = `b${id}`): Pr => ({
  id,
  title,
  branch,
  url: `https://gh/${id}`,
});

export const stubActions: Actions = {
  loadPrs: async () => ({ currentBranch: "main", prs: [] }),
  loadRuns: async () => ({ branch: "main", runs: [] }),
  openPr: () => {},
  runTest: async () => ({ status: "pass", output: "", ms: 0 }),
  tell: () => {},
  notify: () => {},
};

type Reply = { stdout?: string; stderr?: string; code?: number };

export const stubExec: Exec = async () => ({ stdout: "", stderr: "", code: 0 });

export function spyExec(exec: Exec = stubExec) {
  const calls: string[][] = [];
  const spied: Exec = (command, args, options) => {
    calls.push([command, ...args]);
    return exec(command, args, options);
  };
  return { exec: spied, calls };
}

export function mockExec(replies: Record<string, Reply>) {
  return spyExec(async (command, args, options) => ({
    ...(await stubExec(command, args, options)),
    ...replies[command],
  }));
}

export type Component = {
  render(width: number): readonly string[];
  handleInput(data: string): void;
  handleMouse(event: {
    type: string;
    button: string;
    x?: number;
    y?: number;
    screenX?: number;
    width?: number;
  }): unknown;
};

type Shown = { anchor: string; width: string; nonCapturing: boolean };

type Opened = {
  options: Record<string, unknown>;
  shownWith: Shown;
  component: Component;
  closed: boolean;
  focused: boolean;
};

export function fakeUi(theme = plain, terminalRows = 40) {
  const opened: Opened[] = [];
  const custom = (factory: (...args: unknown[]) => Component, options: Opened["options"] = {}) =>
    new Promise<void>((resolve) => {
      const { overlayOptions } = options as { overlayOptions: Shown | (() => Shown) };
      const shownWith = typeof overlayOptions === "function" ? overlayOptions() : overlayOptions;
      const entry = { options, shownWith, closed: false, focused: false } as Opened;
      const done = () => {
        entry.closed = true;
        resolve();
      };
      entry.component = factory({ requestRender() {}, terminal: { rows: terminalRows } }, theme, keybindings, done);
      opened.push(entry);
      (options.onHandle as ((handle: unknown) => void) | undefined)?.({
        focus: () => (entry.focused = true),
        unfocus: () => (entry.focused = false),
        isFocused: () => entry.focused,
      });
    });
  return { opened, custom: custom as unknown as DockUi["custom"] };
}
