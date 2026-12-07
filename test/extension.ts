import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Handler = (...given: never[]) => unknown;

export function pluggedIn(extension: (pi: ExtensionAPI) => void) {
  const handlers: Record<string, Handler> = {};
  const listeners: Record<string, Handler> = {};
  extension({
    on: (name: string, handler: Handler) => (handlers[name] = handler),
    events: { on: (channel: string, listener: Handler) => (listeners[channel] = listener) },
  } as unknown as ExtensionAPI);
  const found = <Listens extends Handler>(among: Record<string, Handler>, name: string) => {
    if (!among[name]) throw new Error(`the extension does not listen for ${name}`);
    return among[name] as Listens;
  };
  return {
    handlerOf: <Listens extends Handler>(event: string) => found<Listens>(handlers, event),
    listenerOn: <Listens extends Handler>(channel: string) => found<Listens>(listeners, channel),
  };
}

export function handlerOf<Listens extends Handler>(extension: (pi: ExtensionAPI) => void, event: string): Listens {
  return pluggedIn(extension).handlerOf<Listens>(event);
}
