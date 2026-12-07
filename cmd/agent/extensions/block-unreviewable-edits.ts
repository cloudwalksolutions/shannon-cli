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
};
type Rule = { reason: string; commands: string[]; signs?: Sign[] };
export type Rules = {
  scratch: string[];
  sourceFiles: { extensions: string[]; names: string[] };
  rules: Rule[];
};

const USE_TOOLS =
  "Use the edit tool (exact string replacement) or the write tool (full file) so the change is reviewable as a diff.";

const isAnOption = (word: string) => word.startsWith("-");

function hasShortFlag(word: string, flag: string, valueAfter: string): boolean {
  if (!isAnOption(word) || word.startsWith("--")) return false;
  for (const letter of word.slice(1)) {
    if (letter === flag) return true;
    if (valueAfter.includes(letter)) return false;
  }
  return false;
}

function valuesOf(options: string[], given: string[]): string[] {
  return given.flatMap((word, at) => {
    const option = options.find((each) => word === each || word.startsWith(`${each}=`));
    if (option === undefined) return [];
    return [word === option ? (given[at + 1] ?? "") : word.slice(option.length + 1)];
  });
}

class EditGuard {
  constructor(private readonly rules: Rules) {}

  denies(typed: string): string | undefined {
    const { commands, unreadable } = readShell(typed);
    if (unreadable) return `Blocked: the command could not be read (${unreadable}).`;
    const reason =
      this.rules.rules.find((rule) => commands.some((command) => this.breaks(rule, command)))?.reason ??
      (commands.some((command) => command.writesTo.some(this.isASourceFile)) && "shell redirect over a source file");
    return reason ? `Blocked: ${reason}. ${USE_TOOLS}` : undefined;
  }

  private breaks(rule: Rule, command: Command): boolean {
    const runs = rule.commands.some((program) => isVersionOf(command.name, program));
    return runs && (!rule.signs || rule.signs.some((sign) => this.shows(sign, command)));
  }

  private shows(sign: Sign, { given, fed }: Command): boolean {
    if (sign.writes) return WRITTEN_TO[sign.writes](given, sign.options ?? [], this.isScratch).some(this.isASourceFile);
    if (sign.code) {
      const handedOver = [fed ?? "", ...given.filter((_, at) => sign.after?.includes(given[at - 1]))];
      return handedOver.some((code) => new RegExp(sign.code as string).test(code));
    }
    if (sign.flag) return given.some((word) => hasShortFlag(word, sign.flag as string, sign.valueAfter ?? ""));
    if (sign.words) return given.some((_, at) => sign.words?.every((word, next) => given[at + next] === word));
    return valuesOf([sign.option ?? ""], given).length > 0;
  }

  private readonly isScratch = (path: string) => this.rules.scratch.some((folder) => path.includes(folder));

  private readonly isASourceFile = (path: string) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const { names, extensions } = this.rules.sourceFiles;
    const known = names.includes(name) || extensions.includes(name.slice(name.lastIndexOf(".") + 1));
    return known && !this.isScratch(path);
  };
}

const WRITTEN_TO = {
  each: (given: string[]) => given.filter((word) => !isAnOption(word)),
  valueOf: (given: string[], options: string[]) => valuesOf(options, given),
  lastFromScratch: (given: string[], _options: string[], isScratch: (path: string) => boolean) => {
    const paths = given.filter((word) => !isAnOption(word));
    return paths.slice(0, -1).some(isScratch) ? paths.slice(-1) : [];
  },
};

const isVersionOf = (name: string, program: string) =>
  name.startsWith(program) && /^[\d.]*$/.test(name.slice(program.length));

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
