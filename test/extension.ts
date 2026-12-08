import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Handler = (...given: never[]) => unknown;

type Lifecycle = (event: unknown, ctx: unknown) => unknown;

export type Reply = { stdout: string; stderr: string; code: number };

export type ExecOptions = { timeout?: number; signal?: AbortSignal };

export type PiExec = (command: string, args: string[], options?: ExecOptions) => Promise<Reply>;

export function spyPi(exec: PiExec = async () => ({ stdout: "", stderr: "", code: 0 })) {
  const handlers: Record<string, Handler> = {};
  const listeners: Record<string, Handler> = {};
  const pressed: Record<string, (ctx: unknown) => unknown> = {};
  const shortcuts: string[] = [];
  const sent: unknown[][] = [];
  const api = {
    on: (name: string, handler: Handler) => (handlers[name] = handler),
    events: { on: (channel: string, listener: Handler) => (listeners[channel] = listener) },
    registerShortcut: (key: string, options: { handler: (ctx: unknown) => unknown }) => {
      shortcuts.push(key);
      pressed[key] = options.handler;
    },
    sendMessage: (...args: unknown[]) => sent.push(args),
    exec,
  } as unknown as ExtensionAPI;
  const found = <Listens extends Handler>(among: Record<string, Handler>, name: string) => {
    if (!among[name]) throw new Error(`the extension does not listen for ${name}`);
    return among[name] as Listens;
  };
  const handlerOf = <Listens extends Handler>(event: string) => found<Listens>(handlers, event);
  return {
    api,
    shortcuts,
    sent,
    handlerOf,
    listenerOn: <Listens extends Handler>(channel: string) => found<Listens>(listeners, channel),
    startSession: (ctx: unknown) => handlerOf<Lifecycle>("session_start")({}, ctx),
    shutDownSession: () => handlerOf<Lifecycle>("session_shutdown")({}, {}),
    pressShortcut: async (key: string, ctx: unknown) => {
      if (!pressed[key]) throw new Error(`the extension has no shortcut ${key}`);
      await pressed[key](ctx);
    },
  };
}

export function pluggedIn(extension: (pi: ExtensionAPI) => void) {
  const pi = spyPi();
  extension(pi.api);
  return pi;
}
