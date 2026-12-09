import { replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";

export function visibleText(value: unknown): string {
  return replaceControlCharacters(stripTerminalSequences(String(value)));
}

const ESCAPE = "\u001b";

const COLOURS = new RegExp(`(${ESCAPE}\\[[0-9;:]*m)`);

const BACK_TO_PLAIN = `${ESCAPE}[0m`;

export function colouredText(value: unknown): string {
  const parts = String(value).split(COLOURS);
  return parts.map((part, at) => (at % 2 === 1 ? part : visibleText(part))).join("");
}

export function endAtPlain(row: string): string {
  return !row.includes(ESCAPE) || row.endsWith(BACK_TO_PLAIN) ? row : `${row}${BACK_TO_PLAIN}`;
}

export const listChoices = (choices: unknown[]) => `${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}`;

export const isPlainText = (name: string) => name.trim() !== "" && visibleText(name) === name;

export class NameRules {
  constructor(private readonly kind: string) {}

  validate(name: string, isTaken: (name: string) => boolean): string | undefined {
    const { kind } = this;
    if (!name.trim()) return `A ${kind} needs a name`;
    if (!isPlainText(name)) return `A ${kind}'s name must be plain text on one line`;
    if (isTaken(name)) return `There is already a ${kind} called ${name}`;
    return undefined;
  }
}
