import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Handler = (...given: never[]) => unknown;

type Lifecycle = (event: unknown, ctx: unknown) => unknown;

type Completion = { value: string };

type Command = {
  handler(args: string, ctx: unknown): Promise<void>;
  getArgumentCompletions?(typed: string): Completion[] | null;
};

type Tool = {
  name: string;
  execute(callId: string, params: object): Promise<{ content: { text: string }[] }>;
};

type TextPart = { type: "text"; text: string };

export type ToolOutcome = { content: TextPart[]; details?: unknown };

type ToolCallHandler = (call: object) => Promise<unknown>;

type ToolResultHandler = (result: object) => Promise<{ content: TextPart[] } | undefined>;

type TurnStartHandler = (start: object) => Promise<{ systemPrompt: string } | undefined>;

type Note = { text: string; level: string };

export type Reply = { stdout: string; stderr: string; code: number };

export type ExecOptions = { timeout?: number; signal?: AbortSignal };

export type PiExec = (command: string, args: string[], options?: ExecOptions) => Promise<Reply>;

export function spyPi(exec: PiExec = async () => ({ stdout: "", stderr: "", code: 0 })) {
  const handlers: Record<string, Handler> = {};
  const listeners: Record<string, Handler> = {};
  const pressed: Record<string, (ctx: unknown) => unknown> = {};
  const shortcuts: string[] = [];
  const sent: unknown[][] = [];
  const sentAsUser: unknown[] = [];
  const emitted: [string, unknown][] = [];
  const tools: Record<string, Tool> = {};
  const commands: Record<string, Command> = {};
  const api = {
    on: (name: string, handler: Handler) => (handlers[name] = handler),
    sendUserMessage: async (content: unknown) => void sentAsUser.push(content),
    events: {
      on: (channel: string, listener: Handler) => (listeners[channel] = listener),
      emit: (channel: string, data: unknown) => void emitted.push([channel, data]),
    },
    registerShortcut: (key: string, options: { handler: (ctx: unknown) => unknown }) => {
      shortcuts.push(key);
      pressed[key] = options.handler;
    },
    sendMessage: (...args: unknown[]) => sent.push(args),
    registerTool: (tool: Tool) => {
      tools[tool.name] = tool;
    },
    registerCommand: (name: string, command: Command) => {
      commands[name] = command;
    },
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
    sentAsUser,
    emitted,
    handlerOf,
    listenerOn: <Listens extends Handler>(channel: string) => found<Listens>(listeners, channel),
    startSession: (ctx: unknown) => handlerOf<Lifecycle>("session_start")({}, ctx),
    shutDownSession: () => handlerOf<Lifecycle>("session_shutdown")({}, {}),
    listToolNames: () => Object.keys(tools),
    useTool: async (name: string, params: object = {}) => {
      if (!tools[name]) throw new Error(`the extension gives the agent no tool ${name}`);
      const { content } = await tools[name].execute("call-1", params);
      return content.map((part) => part.text).join("");
    },
    runCommand: async (name: string, args: string, ctx: unknown) => {
      if (!commands[name]) throw new Error(`the extension has no command ${name}`);
      await commands[name].handler(args, ctx);
    },
    listCompletions: (name: string, typed: string) =>
      (commands[name]?.getArgumentCompletions?.(typed) ?? []).map((completion) => completion.value),
    pressShortcut: async (key: string, ctx: unknown) => {
      if (!pressed[key]) throw new Error(`the extension has no shortcut ${key}`);
      await pressed[key](ctx);
    },
    callTool: (toolName: string, input: object) =>
      handlerOf<ToolCallHandler>("tool_call")({ toolName, input }),
    finishTool: (toolName: string, outcome: ToolOutcome) =>
      handlerOf<ToolResultHandler>("tool_result")({ toolName, ...outcome }),
    startTurn: async (systemPrompt: string) => {
      const turn = await handlerOf<TurnStartHandler>("before_agent_start")({ systemPrompt });

      return turn?.systemPrompt;
    },
    announce: (channel: string, data: unknown) =>
      found<(data: unknown) => unknown>(listeners, channel)(data),
  };
}

export function spyUi() {
  const notes: Note[] = [];
  const notify = (text: string, level: string) => void notes.push({ text, level });

  return { ctx: { ui: { notify } }, notes };
}

export function loadExtension(extension: (pi: ExtensionAPI) => void) {
  const pi = spyPi();
  extension(pi.api);
  return pi;
}
