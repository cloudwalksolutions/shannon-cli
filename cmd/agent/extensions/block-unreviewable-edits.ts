import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Command, readShell } from "../lib/shell-command.ts";

type Sign = {
  flag?: string;
  valueAfter?: string;
  option?: string;
  words?: string[];
  code?: string;
  after?: string[];
  writes?: keyof typeof WRITTEN_TO;
  options?: string[];
  redirectsOverSource?: boolean;
};

const SIGN_KINDS = ["writes", "code", "flag", "words", "option", "redirectsOverSource"] as const;

type SignKind = (typeof SIGN_KINDS)[number];
type Rule = { reason: string; commands: string[]; signs?: Sign[] };
export type Rules = {
  scratch: string[];
  sourceFiles: { extensions: string[]; names: string[] };
  rules: Rule[];
};

const USE_TOOLS =
  "Use the edit tool (exact string replacement) or the write tool (full file) so the change is reviewable as a diff.";

type Files = { isScratch(path: string): boolean; isASourceFile(path: string): boolean };

const SIGNS: Record<keyof Sign & SignKind, (sign: Sign, command: Command, files: Files) => boolean> = {
  writes: (sign, command, files) =>
    WRITTEN_TO[sign.writes as keyof typeof WRITTEN_TO](command, sign.options ?? [], files.isScratch).some(
      files.isASourceFile,
    ),
  code: (sign, command) =>
    command.codeHandedOver(sign.after).some((code) => new RegExp(sign.code as string).test(code)),
  flag: (sign, command) => command.hasShortFlag(sign.flag as string, sign.valueAfter),
  words: (sign, command) => command.hasWords(sign.words ?? []),
  option: (sign, command) => command.valuesOf([sign.option as string]).length > 0,
  redirectsOverSource: (_sign, command, files) => command.writesTo.some(files.isASourceFile),
};

function kindOf(sign: Sign): SignKind {
  const kind = SIGN_KINDS.find((each) => sign[each] !== undefined);
  if (!kind) throw new Error(`a sign of no kind the guard knows: ${JSON.stringify(sign)}`);
  return kind;
}

class EditGuard implements Files {
  constructor(private readonly rules: Rules) {
    for (const rule of rules.rules) for (const sign of rule.signs ?? []) kindOf(sign);
  }

  denies(typed: string): string | undefined {
    const { commands, unreadable } = readShell(typed);
    if (unreadable) return `Blocked: the command could not be read (${unreadable}).`;
    const reason = this.rules.rules.find((rule) => commands.some((command) => this.breaks(rule, command)))?.reason;
    return reason ? `Blocked: ${reason}. ${USE_TOOLS}` : undefined;
  }

  private breaks(rule: Rule, command: Command): boolean {
    const runs = rule.commands.length === 0 || rule.commands.some((program) => command.isA(program));
    return runs && (!rule.signs || rule.signs.some((sign) => SIGNS[kindOf(sign)](sign, command, this)));
  }

  readonly isScratch = (path: string) => this.rules.scratch.some((folder) => path.includes(folder));

  readonly isASourceFile = (path: string) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const { names, extensions } = this.rules.sourceFiles;
    const known = names.includes(name) || extensions.includes(name.slice(name.lastIndexOf(".") + 1));
    return known && !this.isScratch(path);
  };
}

const WRITTEN_TO = {
  each: (command: Command) => command.paths(),
  valueOf: (command: Command, options: string[]) => command.valuesOf(options),
  lastFromScratch: (command: Command, _options: string[], isScratch: (path: string) => boolean) => {
    const paths = command.paths();
    return paths.slice(0, -1).some(isScratch) ? paths.slice(-1) : [];
  },
};

export function denialReason(typed: string, rules: Rules): string | undefined {
  return new EditGuard(rules).denies(typed);
}

const agentDir = () => process.env.PI_CODING_AGENT_DIR ?? "";

export function loadRules(path = join(agentDir(), "edit-guard.json")): Rules {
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

type Denial = (command: string) => string | undefined;

function denialByItsRules(): Denial {
  try {
    const guard = new EditGuard(loadRules());
    return (command) => guard.denies(command);
  } catch (error) {
    const why = `Blocked: the edit guard's rules could not be read (${(error as Error).message}). Start shannon again to restore them.`;
    return () => why;
  }
}

export default function (pi: ExtensionAPI) {
  const denial = denialByItsRules();
  const shells = loadShellTools();
  pi.on("tool_call", async (event) => {
    const shell = shells[event.toolName];
    if (!shell) return;
    const command = String((event.input as Record<string, unknown>)[shell.commandArgument] ?? "");
    const reason = denial(command);
    if (reason) return { block: true, reason };
  });
}
