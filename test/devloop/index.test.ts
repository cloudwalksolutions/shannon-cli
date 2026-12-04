import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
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

    expect(pi.shortcuts).toContain("alt+r");
    expect(pi.shortcuts).not.toContain("alt+o");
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

  it("widens on the configured key and opens the next session at the saved width", async () => {
    const where = folders({ dock: { width: "35%" } });
    const opened: { width: string }[] = [];
    const custom = (factory: (...args: unknown[]) => unknown, options: { overlayOptions: { width: string } }) => {
      factory({ requestRender() {} }, plain, {}, () => {});
      opened.push(options.overlayOptions);
    };
    const first = fakePi();
    devloop(first as never, where);
    await first.pressed["alt+o"]({ mode: "tui", ui: { custom } });
    await first.pressed["alt+."]({ mode: "tui", ui: { custom } });

    const next = fakePi();
    devloop(next as never, where);
    await next.pressed["alt+o"]({ mode: "tui", ui: { custom } });

    const [first35, widenedLive, nextSession] = opened.map((options) => options.width);
    expect({ first35, widenedLive, nextSession }).toEqual({ first35: "35%", widenedLive: "40%", nextSession: "40%" });
  });

  it("keeps its state in the agent's own folder, never the project", async () => {
    const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
    vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
    const pi = fakePi();
    const custom = (factory: (...args: unknown[]) => unknown) => factory({ requestRender() {} }, plain, {}, () => {});
    devloop(pi as never);

    await pi.pressed["alt+o"]({ mode: "tui", ui: { custom } });
    await pi.pressed["alt+."]({ mode: "tui", ui: { custom } });
    vi.unstubAllEnvs();

    expect(existsSync(join(agentDir, "devloop-state.json"))).toBe(true);
  });

  it("opens the dock when the session starts only if the config asks", () => {
    const opensOnStart = (project: object) => {
      const pi = fakePi();
      let opened = false;
      devloop(pi as never, folders(project));
      pi.handlers.session_start({}, { mode: "tui", ui: { notify() {}, custom: () => (opened = true) } });
      return opened;
    };

    expect([opensOnStart({}), opensOnStart({ openOnStart: true })]).toEqual([false, true]);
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
