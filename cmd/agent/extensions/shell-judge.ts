import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ShellJudge, type Verdict } from "../lib/shell-judge.ts";
import { agentDir, ShellTools } from "../lib/shell-tools.ts";

export const LINK = "shannon-shell-judge";

const SHELL = "bash";
const LOCAL = "local";
const PATIENCE_MS = 20_000;

export type Ask = {
  surface?: string | null;
  command?: string;
  toolCallId?: string;
  accessIntent?: { surface: string; askingUnits?: readonly { command: string }[] };
  payload?: { request?: { matchedPattern?: string | null } };
};

const CATCH_ALL = "*";

const isWrittenRule = (pattern: string | null | undefined): boolean =>
  Boolean(pattern) && pattern !== CATCH_ALL && !pattern?.startsWith("<");

class CommandsInFlight {
  private readonly wholeCommandOf = new Map<string, string>();

  record(toolCallId: string, command: string): void {
    this.wholeCommandOf.set(toolCallId, command);
  }

  finish(toolCallId: string): void {
    this.wholeCommandOf.delete(toolCallId);
  }

  clear(): void {
    this.wholeCommandOf.clear();
  }

  findCommandAskedAbout({ surface, command, accessIntent, toolCallId }: Ask): string | undefined {
    if ((accessIntent?.surface ?? surface) !== SHELL) return undefined;
    const asking = accessIntent?.askingUnits?.map((unit) => unit.command).join("\n") ?? command;
    return this.wholeCommandOf.get(toolCallId ?? "") ?? asking;
  }
}
type Permissions = {
  registerAuthorizer(name: string, authorize: (ask: Ask) => Promise<Verdict>): () => void;
  checkPermission(surface: string, value?: string): { state: string };
};
type PermissionsOf = (sessionId: string) => Promise<Permissions | undefined>;
type Session = Pick<ExtensionContext, "model" | "modelRegistry" | "cwd">;
type Model = NonNullable<Session["model"]>;

async function installedPermissions(sessionId: string): Promise<Permissions | undefined> {
  const service = join(
    agentDir(),
    "npm/node_modules/@gotgenes/pi-permission-system/src/service.ts",
  );
  return (await import(service)).getPermissionsService(sessionId);
}

function listModelsInPreferenceOrder(
  { model: own, modelRegistry }: Session,
  chosen: string | undefined,
): Model[] {
  const connected = modelRegistry.getAvailable();
  const preferred = [
    connected.find((model) => `${model.provider}/${model.id}` === chosen),
    connected.find((model) => model.provider === LOCAL),
    own,
  ];
  return [...new Set(preferred)].filter((model): model is Model => model !== undefined);
}

function askThrough(modelRegistry: Session["modelRegistry"]) {
  return async (
    model: Model,
    rules: string,
    command: string,
    giveUp: AbortSignal,
  ): Promise<string> => {
    const content = [{ type: "text" as const, text: command }];
    const typed = { role: "user" as const, content, timestamp: Date.now() };
    const reply = await modelRegistry.complete(
      model,
      { systemPrompt: rules, messages: [typed] },
      { signal: giveUp },
    );
    return reply.content.map((part) => (part.type === "text" ? part.text : "")).join("");
  };
}

export function modelChosenIn(agentDir: string): string | undefined {
  try {
    const { model } = JSON.parse(readFileSync(join(agentDir, "shell-judge.json"), "utf8"));
    return typeof model === "string" ? model : undefined;
  } catch {
    return undefined;
  }
}

export function judgingShell(permissionsOf: PermissionsOf, chosenModel: () => string | undefined) {
  return (pi: ExtensionAPI) => {
    let session: Session | undefined;
    let registered: Promise<(() => void) | undefined> | undefined;
    const inFlight = new CommandsInFlight();
    const authorize = async (permissions: Permissions, ask: Ask): Promise<Verdict> => {
      const asking = inFlight.findCommandAskedAbout(ask);
      if (asking === undefined || !session) return { kind: "defer" };
      if (isWrittenRule(ask.payload?.request?.matchedPattern)) return { kind: "defer" };
      const models = listModelsInPreferenceOrder(session, chosenModel());
      const pathRules = {
        isDenied: (path: string) => permissions.checkPermission("path", path).state === "deny",
        cwd: session.cwd,
        home: homedir(),
      };
      return new ShellJudge(
        models,
        askThrough(session.modelRegistry),
        PATIENCE_MS,
        pathRules,
      ).judge(asking);
    };
    pi.on("session_start", (_event, ctx) => {
      session = ctx;
    });
    const shells = ShellTools.load();
    pi.on("tool_call", (event) => {
      const command = shells.commandOf(event);
      if (command !== undefined) inFlight.record(event.toolCallId, command);
    });
    pi.on("tool_execution_end", (event) => {
      inFlight.finish(event.toolCallId);
    });
    pi.events.on("permissions:ready", (data) => {
      const { sessionId } = data as { sessionId: string | null };
      if (registered || !sessionId) return;
      registered = permissionsOf(sessionId)
        .then((permissions) =>
          permissions?.registerAuthorizer(LINK, (ask) => authorize(permissions, ask)),
        )
        .catch(() => undefined);
    });
    pi.on("session_shutdown", () => {
      void registered?.then((unregister) => unregister?.());
      registered = undefined;
      inFlight.clear();
    });
  };
}

export default judgingShell(installedPermissions, () => modelChosenIn(agentDir()));
