import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Handler = (...given: never[]) => unknown;

export function handlerOf<Listens extends Handler>(extension: (pi: ExtensionAPI) => void, event: string): Listens {
  const handlers: Record<string, Handler> = {};
  extension({ on: (name: string, handler: Handler) => (handlers[name] = handler) } as unknown as ExtensionAPI);
  const listens = handlers[event];
  if (!listens) throw new Error(`the extension does not listen for ${event}`);
  return listens as Listens;
}
