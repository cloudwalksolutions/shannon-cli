import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ShellJudge, type Verdict } from "../lib/shell-judge.ts";

export const LINK = "shannon-shell-judge";

const SHELL = "bash";
const LOCAL = "local";
const PATIENCE_MS = 20_000;

type Ask = { surface?: string | null; command?: string; accessIntent?: { surface: string } };
type Permissions = { registerAuthorizer(name: string, authorize: (ask: Ask) => Promise<Verdict>): () => void };
type PermissionsOf = (sessionId: string) => Promise<Permissions | undefined>;
type Session = Pick<ExtensionContext, "model" | "modelRegistry">;
type Model = NonNullable<Session["model"]>;

async function installedPermissions(sessionId: string): Promise<Permissions | undefined> {
  const service = join(
    process.env.PI_CODING_AGENT_DIR ?? "",
    "npm/node_modules/@gotgenes/pi-permission-system/src/service.ts",
  );
  return (await import(service)).getPermissionsService(sessionId);
}

function judgeFor({ model: own, modelRegistry }: Session): ShellJudge<Model> {
  const local = modelRegistry.getAvailable().find((model) => model.provider === LOCAL);
  const models = [local, own].filter((model): model is Model => model !== undefined);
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

export function judgingShell(permissionsOf: PermissionsOf) {
  return (pi: ExtensionAPI) => {
    let session: Session | undefined;
    let registered: Promise<(() => void) | undefined> | undefined;
    const authorize = async (ask: Ask): Promise<Verdict> => {
      const isAShellCommand = (ask.accessIntent?.surface ?? ask.surface) === SHELL && ask.command !== undefined;
      if (!isAShellCommand || !session) return { kind: "defer" };
      return judgeFor(session).judge(ask.command as string);
    };
    pi.on("session_start", (_event, ctx) => {
      session = ctx;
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
    });
  };
}

export default judgingShell(installedPermissions);
