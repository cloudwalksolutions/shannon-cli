import { replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";

export function visibleText(value: unknown): string {
  return replaceControlCharacters(stripTerminalSequences(String(value)));
}

export const isPlainText = (name: string) => name.trim() !== "" && visibleText(name) === name;

export function whatIsWrongWithName(
  kind: string,
  name: string,
  isTaken: (name: string) => boolean,
): string | undefined {
  if (!name.trim()) return `A ${kind} needs a name`;
  if (!isPlainText(name)) return `A ${kind}'s name must be plain text on one line`;
  if (isTaken(name)) return `There is already a ${kind} called ${name}`;
  return undefined;
}
