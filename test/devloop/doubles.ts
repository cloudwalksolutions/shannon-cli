import { stripVTControlCharacters } from "node:util";
import { vi } from "vitest";
import type { Exec } from "../../cmd/agent/extensions/devloop/command.ts";
import type { DockUi } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { Paint } from "../../cmd/agent/extensions/devloop/frame.ts";
import type { Panel } from "../../cmd/agent/extensions/devloop/panel.ts";
import type { Pr } from "../../cmd/agent/extensions/devloop/prs.ts";
import type { Told } from "../../cmd/agent/extensions/devloop/report-dialog.ts";
import type { Run, Status } from "../../cmd/agent/extensions/devloop/runs.ts";
import type { ScopesByName } from "../../cmd/agent/extensions/devloop/scopes.ts";

export const stubPaint: Paint = { fg: (_token, text) => text, bg: (_token, text) => text };

export const taggedFg: Paint = { ...stubPaint, fg: (token, text) => `<${token}>${text}` };

export const bracketedBg: Paint = { ...stubPaint, bg: (_token, text) => `[${text}]` };

export const literalKeybindings = { matches: (data: string, action: string) => data === action };

export const alt = (key: string) => `\x1b${key}`;

export const encodeKeypress = (key: string) =>
  key.replace(/^shift\+([a-z])$/, (_, letter) => letter.toUpperCase());

export const run = (name: string, status: Status = "pass", url = ""): Run => ({
  id: name,
  name,
  url,
  status,
});

export const pr = (id: string, title = `t${id}`, branch = `b${id}`): Pr => ({
  id,
  title,
  branch,
  url: `https://gh/${id}`,
});

export function fakeScopesFile(loaded: ScopesByName = {}) {
  let scopes = { ...loaded };
  return {
    readScopes: () => scopes,
    set: (name: string, searches: string[]): string | undefined => {
      scopes = { ...scopes, [name]: searches };
      return undefined;
    },
    remove: (name: string): string | undefined => {
      const { [name]: _removed, ...rest } = scopes;
      scopes = rest;
      return undefined;
    },
  };
}

export const stubPanel = (title: string, given: Partial<Panel> = {}): Panel => ({
  name: title,
  title: () => title,
  badge: () => "",
  summary: () => undefined,
  render: () => [],
  move: () => true,
  chooseRow: () => true,
  handleDoubleClick: () => {},
  moveToTop: () => {},
  moveToBottom: () => {},
  keys: () => [],
  isBusy: () => false,
  close: () => {},
  ...given,
});

export const press = (panel: Pick<Panel, "keys">, key: string) =>
  panel
    .keys()
    .find((entry) => entry.key === key)
    ?.act();

export async function pressAndSettle(panel: Pick<Panel, "keys">, key: string) {
  press(panel, key);
  await vi.advanceTimersByTimeAsync(0);
}

export const idle = { focused: false, spin: 0, rows: 8 };

export const stubPrompts = (...answers: (string | undefined)[]) => ({
  askText: async () => answers.shift(),
  askToTell: async () => undefined,
  confirm: async () => true,
});

export const decliningPrompts = {
  askText: async () => undefined,
  askToTell: async () => undefined,
  confirm: async () => false,
};

export const spyTellingPrompts = (context = "") => {
  const asked: string[] = [];
  const prompts = {
    ...decliningPrompts,
    askToTell: async (report: string): Promise<Told> => {
      asked.push(report);
      return { context, delivery: "whenFree" };
    },
  };
  return { prompts, asked };
};

type Reply = { stdout?: string; stderr?: string; code?: number; killed?: boolean };

export const stubExec: Exec = async () => ({ stdout: "", stderr: "", code: 0 });

export function spyExec(exec: Exec = stubExec) {
  const calls: string[][] = [];
  const spied: Exec = (command, args, options) => {
    calls.push([command, ...args]);
    return exec(command, args, options);
  };
  return { exec: spied, calls };
}

export function spyExecWithReplies(replies: Record<string, Reply>) {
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

export type Terminal = { kittyProtocolActive: boolean; modifyOtherKeysActive?: boolean };

export function fakeUi({
  rows: terminalRows = 40,
  terminal = { kittyProtocolActive: true } as Terminal,
} = {}) {
  const theme = stubPaint;
  const opened: Opened[] = [];
  const renders = { count: 0 };
  const keyboard: { owner: unknown } = { owner: null };
  const widgets = new Map<string, { component: Component; options?: { placement?: string } }>();
  const tui = {
    requestRender: () => renders.count++,
    terminal: { rows: terminalRows, ...terminal },
    setFocus: (component: unknown) => {
      keyboard.owner = component;
    },
    getFocusedComponent: () => keyboard.owner,
  };
  const custom = (factory: (...args: unknown[]) => Component, options: Opened["options"] = {}) =>
    new Promise<unknown>((resolve) => {
      const { overlayOptions } = options as { overlayOptions: Shown | (() => Shown) };
      const shownWith = typeof overlayOptions === "function" ? overlayOptions() : overlayOptions;
      const entry = { options, shownWith, closed: false, focused: false } as Opened;
      const done = (result?: unknown) => {
        entry.closed = true;
        resolve(result);
      };
      entry.component = factory(tui, theme, literalKeybindings, done);
      opened.push(entry);
      void Promise.resolve().then(() => {
        if (entry.closed) return;
        (options.onHandle as ((handle: unknown) => void) | undefined)?.({
          focus: () => (entry.focused = true),
          unfocus: () => (entry.focused = false),
          isFocused: () => entry.focused,
        });
      });
    });
  const setWidget = (
    key: string,
    factory?: (tui: unknown, theme: unknown) => Component,
    options?: { placement?: string },
  ) => {
    if (factory) widgets.set(key, { component: factory(tui, theme), options });
    else widgets.delete(key);
  };
  const topOverlay = () => opened.at(-1);
  return {
    opened,
    renders,
    overlayWidth: () => topOverlay()?.shownWith.width,
    type: (key: string) => topOverlay()?.component.handleInput(key),
    screen: (width: number) =>
      topOverlay()?.component.render(width).map(stripVTControlCharacters) ?? [],
    focusedComponent: () => keyboard.owner,
    setFocus: (component: unknown) => {
      keyboard.owner = component;
    },
    belowEditorWidget: () => {
      const shown = widgets.get("devloop");
      return shown?.options?.placement === "belowEditor" ? shown.component : undefined;
    },
    setWidget: setWidget as unknown as DockUi["setWidget"],
    custom: custom as unknown as DockUi["custom"],
  };
}
