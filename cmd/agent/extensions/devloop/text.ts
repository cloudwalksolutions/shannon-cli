import { replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";

export function visibleText(value: unknown): string {
  return replaceControlCharacters(stripTerminalSequences(String(value)));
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
