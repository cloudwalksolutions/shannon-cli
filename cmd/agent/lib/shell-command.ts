const isAnOption = (word: string) => word.startsWith("-");

export class Command {
  constructor(
    readonly name: string,
    readonly given: string[],
    readonly writesTo: string[] = [],
    readonly fed?: string,
  ) {}

  isA(program: string): boolean {
    return this.name.startsWith(program) && /^[\d.]*$/.test(this.name.slice(program.length));
  }

  hasShortFlag(flag: string, valueAfter = ""): boolean {
    return this.given.some((word) => {
      if (!isAnOption(word) || word.startsWith("--")) return false;
      const letters = [...word.slice(1)];
      const until = letters.findIndex((letter) => letter === flag || valueAfter.includes(letter));
      return until >= 0 && letters[until] === flag;
    });
  }

  valuesOf(options: string[]): string[] {
    return this.given.flatMap((word, at) => {
      const option = options.find((each) => word === each || word.startsWith(`${each}=`));
      if (option === undefined) return [];
      return [word === option ? (this.given[at + 1] ?? "") : word.slice(option.length + 1)];
    });
  }

  hasWords(sequence: string[]): boolean {
    return this.given.some((_, at) =>
      sequence.every((word, next) => this.given[at + next] === word),
    );
  }

  paths(): string[] {
    return this.given.filter((word) => !isAnOption(word));
  }

  codeHandedOver(after: string[] = []): string[] {
    return [this.fed ?? "", ...this.given.filter((_, at) => after.includes(this.given[at - 1]))];
  }
}

export type Shell = { commands: Command[]; unreadable?: string };

class Unreadable extends Error {}

const ENDS_A_COMMAND = [";", "&", "|", "\n"];
const SUBSTITUTED = "$(…)";
const SETS_A_VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*=/;

function afterItsSettings(words: string[]): string[] {
  const program = words.findIndex((word) => !SETS_A_VARIABLE.test(word));
  return program < 0 ? [] : words.slice(program);
}

function afterOptions(optionsWithAValue: string[] = []) {
  return (given: string[]): string[] => {
    let at = 0;
    while (at < given.length && (isAnOption(given[at]) || SETS_A_VARIABLE.test(given[at]))) {
      at += optionsWithAValue.includes(given[at]) ? 2 : 1;
    }
    return given.slice(at);
  };
}

function afterExec(given: string[]): string[] {
  const exec = given.findIndex((word) => ["-exec", "-execdir", "-ok", "-okdir"].includes(word));
  return exec < 0 ? [] : given.slice(exec + 1);
}

const RUNS_WHAT_IT_IS_GIVEN: Record<string, (given: string[]) => string[]> = {
  sudo: afterOptions(["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U"]),
  env: afterOptions(["-u", "-C", "-S"]),
  xargs: afterOptions(["-n", "-P", "-I", "-L", "-s", "-d", "-E", "-a"]),
  nice: afterOptions(["-n"]),
  timeout: (given) => afterOptions(["-s", "-k"])(given).slice(1),
  time: afterOptions(),
  nohup: afterOptions(),
  command: afterOptions(),
  exec: afterOptions(["-a"]),
  npx: afterOptions(["-p", "--package", "-c"]),
  find: afterExec,
};

const SHELLS = ["sh", "bash", "zsh", "dash", "ksh"];
const RUNS_A_SCRIPT = /^-[a-z]*c$/;

function scriptGivenTo({ name, given }: Command): string | undefined {
  if (name === "eval") return given.join(" ");
  const script = SHELLS.includes(name) ? given.findIndex((word) => RUNS_A_SCRIPT.test(word)) : -1;
  return script < 0 ? undefined : given[script + 1];
}

function findCommandsRunInside(command: Command): Command[] {
  const script = scriptGivenTo(command);
  if (script !== undefined) return new Reading(script).read();
  const words = RUNS_WHAT_IT_IS_GIVEN[command.name]?.(command.given) ?? [];
  if (words.length === 0) return [];
  const inner = named(words);
  return [inner, ...findCommandsRunInside(inner)];
}

function named(words: string[], { writesTo, fed }: Redirected = { writesTo: [] }): Command {
  const [program = "", ...given] = afterItsSettings(words);
  return new Command(program.slice(program.lastIndexOf("/") + 1), given, writesTo, fed);
}

type Redirected = { writesTo: string[]; fed?: string };

const CONTINUES_THE_LINE = /\\\n/g;

class Reading {
  private commands: Command[] = [];
  private at = 0;
  private typed: string;

  constructor(typed: string) {
    this.typed = typed.replace(CONTINUES_THE_LINE, "");
  }

  commandsUntil(closing?: string): void {
    while (this.at < this.typed.length) {
      const char = this.typed[this.at];
      if (char === closing) {
        this.at += 1;
        return;
      }
      if (ENDS_A_COMMAND.includes(char) || /\s/.test(char)) this.at += 1;
      else if (char === "(") {
        this.at += 1;
        this.commandsUntil(")");
      } else this.command(closing);
    }
    if (closing) throw new Unreadable(`a ${closing} is never closed`);
  }

  read(): Command[] {
    this.commandsUntil();
    return this.commands;
  }

  private command(closing?: string): void {
    const words: string[] = [];
    const redirected: Redirected = { writesTo: [] };
    const substituted: Command[] = [];
    const outer = this.commands;
    this.commands = substituted;
    while (this.at < this.typed.length) {
      const char = this.typed[this.at];
      if (this.redirect(redirected, closing)) continue;
      if (char === "#") this.at = this.endOfLine();
      if (char === "#" || ENDS_A_COMMAND.includes(char) || char === closing) break;
      if (/\s/.test(char)) this.at += 1;
      else words.push(this.word(closing));
    }
    this.commands = outer;
    const command = named(words, redirected);
    if (command.name || command.writesTo.length > 0)
      this.commands.push(command, ...findCommandsRunInside(command));
    this.commands.push(...substituted);
  }

  private endOfLine(): number {
    const end = this.typed.indexOf("\n", this.at);
    return end < 0 ? this.typed.length : end;
  }

  private redirect(command: Redirected, closing?: string): boolean {
    const [spelled, , arrow] = /^(\d+|&)?(<<-?|>>|>\||>|<)/.exec(this.typed.slice(this.at)) ?? [];
    if (!spelled) return false;
    this.at += spelled.length;
    const joinsAnother = this.typed[this.at] === "&";
    this.at += /^&?[ \t]*/.exec(this.typed.slice(this.at))?.[0].length ?? 0;
    const target = this.word(closing);
    if (arrow.startsWith("<<")) command.fed = this.hereDocumentEndedBy(target);
    else if (arrow !== "<" && !joinsAnother) command.writesTo.push(target);
    return true;
  }

  private hereDocumentEndedBy(delimiter: string): string {
    const starts = this.typed.indexOf("\n", this.at) + 1;
    const lines = starts > 0 ? this.typed.slice(starts).split("\n") : [];
    const ends = lines.findIndex((line) => line.replace(/^\t+/, "") === delimiter);
    if (ends < 0) throw new Unreadable("a here-document is never ended");
    this.typed = this.typed.slice(0, starts) + lines.slice(ends + 1).join("\n");
    return `${lines.slice(0, ends).join("\n")}\n`;
  }

  private word(closing?: string): string {
    let word = "";
    while (this.at < this.typed.length) {
      const char = this.typed[this.at];
      if (/[\s<>]/.test(char) || ENDS_A_COMMAND.includes(char) || char === closing) break;
      this.at += 1;
      if (char === "\\") word += this.typed[this.at++] ?? "";
      else if (char === "'") word += this.upTo("'");
      else if (char === '"') word += this.doubleQuoted();
      else word += this.substituted(char) ?? char;
    }
    return word;
  }

  private upTo(quote: string): string {
    const end = this.typed.indexOf(quote, this.at);
    if (end < 0) throw new Unreadable("a quote is never closed");
    const quoted = this.typed.slice(this.at, end);
    this.at = end + 1;
    return quoted;
  }

  private doubleQuoted(): string {
    let quoted = "";
    while (this.at < this.typed.length) {
      const char = this.typed[this.at];
      this.at += 1;
      if (char === '"') return quoted;
      quoted += this.substituted(char) ?? char;
    }
    throw new Unreadable("a quote is never closed");
  }

  private substituted(char: string): string | undefined {
    if (char === "`") this.commandsUntil("`");
    else if (char === "$" && this.typed[this.at] === "(") {
      this.at += 1;
      this.commandsUntil(")");
    } else return undefined;
    return SUBSTITUTED;
  }
}

export function readShell(typed: string): Shell {
  try {
    return { commands: new Reading(typed).read() };
  } catch (error) {
    if (error instanceof Unreadable) return { commands: [], unreadable: error.message };
    throw error;
  }
}
