import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ShellJudge, type Verdict } from "../lib/shell-judge.ts";
import { agentDir, ShellTools } from "../lib/shell-tools.ts";

export const LINK = "shannon-shell-judge";

const SHELL = "bash";
const LOCAL = "local";
const PATIENCE_MS = 20_000;

type Ask = {
  surface?: string | null;
  command?: string;
  toolCallId?: string;
  accessIntent?: { surface: string; askingUnits?: readonly { command: string }[] };
};

function shellCommandAskedAbout({ surface, command, accessIntent }: Ask): string | undefined {
  if ((accessIntent?.surface ?? surface) !== SHELL) return undefined;
  return accessIntent?.askingUnits?.map((unit) => unit.command).join("\n") ?? command;
}
type Permissions = { registerAuthorizer(name: string, authorize: (ask: Ask) => Promise<Verdict>): () => void };
type PermissionsOf = (sessionId: string) => Promise<Permissions | undefined>;
type Session = Pick<ExtensionContext, "model" | "modelRegistry">;
type Model = NonNullable<Session["model"]>;

async function installedPermissions(sessionId: string): Promise<Permissions | undefined> {
  const service = join(agentDir(), "npm/node_modules/@gotgenes/pi-permission-system/src/service.ts");
  return (await import(service)).getPermissionsService(sessionId);
}

function judgeFor({ model: own, modelRegistry }: Session, chosen: string | undefined): ShellJudge<Model> {
  const connected = modelRegistry.getAvailable();
  const preferred = [
    connected.find((model) => `${model.provider}/${model.id}` === chosen),
    connected.find((model) => model.provider === LOCAL),
    own,
  ];
  const models = [...new Set(preferred)].filter((model): model is Model => model !== undefined);
  return new ShellJudge(
    models,
    async (model, rules, command, giveUp) => {
      const content = [{ type: "text" as const, text: command }];
      const typed = { role: "user" as const, content, timestamp: Date.now() };
      const reply = await modelRegistry.complete(model, { systemPrompt: rules, messages: [typed] }, { signal: giveUp });
      return reply.content.map((part) => (part.type === "text" ? part.text : "")).join("");
    },
    PATIENCE_MS,
  );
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
    const wholeCommandOf = new Map<string, string>();
    const authorize = async (ask: Ask): Promise<Verdict> => {
      const asking = shellCommandAskedAbout(ask);
      if (asking === undefined || !session) return { kind: "defer" };
      return judgeFor(session, chosenModel()).judge(wholeCommandOf.get(ask.toolCallId ?? "") ?? asking);
    };
    pi.on("session_start", (_event, ctx) => {
      session = ctx;
    });
    const shells = ShellTools.load();
    pi.on("tool_call", (event) => {
      const command = shells.commandOf(event);
      if (command !== undefined) wholeCommandOf.set(event.toolCallId, command);
    });
    pi.on("tool_execution_end", (event) => {
      wholeCommandOf.delete(event.toolCallId);
    });
    pi.events.on("permissions:ready", (data) => {
      const { sessionId } = data as { sessionId: string | null };
      if (registered || !sessionId) return;
      registered = permissionsOf(sessionId)
        .then((permissions) => permissions?.registerAuthorizer(LINK, authorize))
        .catch(() => undefined);
    });
    pi.on("session_shutdown", () => {
      void registered?.then((unregister) => unregister?.());
      registered = undefined;
      wholeCommandOf.clear();
    });
  };
}

export default judgingShell(installedPermissions, () => modelChosenIn(agentDir()));
