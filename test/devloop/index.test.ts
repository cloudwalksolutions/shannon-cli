import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import devloop from "../../cmd/agent/extensions/devloop/index.ts";
import { plain } from "./themes.ts";

type Ctx = Record<string, unknown>;

function fakePi() {
  const shortcuts: string[] = [];
  const pressed: Record<string, (ctx: Ctx) => unknown> = {};
  const handlers: Record<string, (event: unknown, ctx: unknown) => unknown> = {};
  return {
    shortcuts,
    pressed,
    handlers,
    registerShortcut: (key: string, options: { handler: (ctx: Ctx) => unknown }) => {
      shortcuts.push(key);
      pressed[key] = options.handler;
    },
    on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => (handlers[event] = handler),
    exec: async () => ({ stdout: "", stderr: "", code: 0 }),
  };
}

function folders(project: object) {
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "repo-"));
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(join(cwd, ".pi", "devloop.json"), JSON.stringify(project));
  return { agentDir, cwd };
}

describe("devloop extension", () => {
  it("toggles the dock on the key the project's config names", () => {
    const pi = fakePi();

    devloop(pi as never, folders({ keys: { toggle: "alt+r" } }));

    expect(pi.shortcuts).toEqual(["alt+r", "alt+n"]);
  });

  it("opens the dock already holding the keyboard on the configured focus key", async () => {
    const pi = fakePi();
    let focused = false;
    const custom = (factory: (...args: unknown[]) => unknown, options: { onHandle(handle: object): void }) => {
      factory({ requestRender() {} }, plain, {}, () => {});
      options.onHandle({ focus: () => (focused = true) });
    };
    devloop(pi as never, folders({ keys: { focus: "alt+f" } }));

    await pi.pressed["alt+f"]({ mode: "tui", ui: { custom } });

    expect(focused).toBe(true);
  });

  it("opens nothing outside the interactive UI", async () => {
    const pi = fakePi();
    let opened = false;
    devloop(pi as never, folders({}));

    await pi.pressed["alt+o"]({ mode: "rpc", ui: { custom: () => (opened = true) } });

    expect(opened).toBe(false);
  });

  it("closes an open dock when the session shuts down", async () => {
    const pi = fakePi();
    let closed = false;
    const custom = (factory: (...args: unknown[]) => unknown) =>
      factory({ requestRender() {} }, plain, {}, () => (closed = true));
    devloop(pi as never, folders({}));

    await pi.pressed["alt+o"]({ mode: "tui", ui: { custom } });
    pi.handlers.session_shutdown({}, {});

    expect(closed).toBe(true);
  });

  it("warns once at session start about every config problem", () => {
    const pi = fakePi();
    const notes: [string, string][] = [];
    const where = folders({ poll: { idleSeconds: 0 } });
    devloop(pi as never, where);

    pi.handlers.session_start({}, { ui: { notify: (text: string, level: string) => notes.push([text, level]) } });

    expect(notes).toEqual([
      [`devloop config: ${join(where.cwd, ".pi", "devloop.json")}: /poll/idleSeconds must be >= 1`, "warning"],
    ]);
  });
});
