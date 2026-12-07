import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export type Rule = { reason: string; match: string; and?: string; unless?: string };

const USE_TOOLS =
  "Use the edit tool (exact string replacement) or the write tool (full file) so the change is reviewable as a diff.";

const matches = (pattern: string, command: string) => new RegExp(pattern, "m").test(command);

export function denialReason(command: string, rules: Rule[]): string | undefined {
  for (const rule of rules) {
    if (
      matches(rule.match, command) &&
      (!rule.and || matches(rule.and, command)) &&
      (!rule.unless || !matches(rule.unless, command))
    ) {
      return `Blocked: ${rule.reason}. ${USE_TOOLS}`;
    }
  }
  return undefined;
}

const agentDir = () => process.env.PI_CODING_AGENT_DIR ?? "";

export function loadRules(path = join(agentDir(), "edit-guard.json")): Rule[] {
  return JSON.parse(readFileSync(path, "utf8"));
}

type ShellTools = Record<string, { commandArgument: string }>;

const BASH: ShellTools = { bash: { commandArgument: "command" } };

function loadShellTools(): ShellTools {
  const permissions = join(agentDir(), "extensions", "pi-permission-system", "config.json");
  try {
    return { ...JSON.parse(readFileSync(permissions, "utf8")).shellTools, ...BASH };
  } catch {
    return BASH;
  }
}

type Guard = (command: string) => string | undefined;

function guardFromItsRules(): Guard {
  try {
    const rules = loadRules();
    return (command) => denialReason(command, rules);
  } catch (error) {
    const why = `Blocked: the edit guard's rules could not be read (${(error as Error).message}). Start shannon again to restore them.`;
    return () => why;
  }
}

export default function (pi: ExtensionAPI) {
  const denial = guardFromItsRules();
  const shells = loadShellTools();
  pi.on("tool_call", async (event) => {
    const shell = shells[event.toolName];
    if (!shell) return;
    const command = String((event.input as Record<string, unknown>)[shell.commandArgument] ?? "");
    const reason = denial(command);
    if (reason) return { block: true, reason };
  });
}
