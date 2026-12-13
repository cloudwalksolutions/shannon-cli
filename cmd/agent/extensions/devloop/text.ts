import { replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";

export function sanitizeText(value: unknown): string {
  return replaceControlCharacters(stripTerminalSequences(String(value)));
}

const ESCAPE = "\u001b";

const COLOUR_SEQUENCE = new RegExp(`(${ESCAPE}\\[[0-9;:]*m)`);

const RESET_SEQUENCE = `${ESCAPE}[0m`;

export function sanitizeKeepingColours(value: unknown): string {
  const parts = String(value).split(COLOUR_SEQUENCE);
  return parts.map((part, index) => (index % 2 === 1 ? part : sanitizeText(part))).join("");
}

export function appendReset(row: string): string {
  return !row.includes(ESCAPE) || row.endsWith(RESET_SEQUENCE) ? row : `${row}${RESET_SEQUENCE}`;
}

export const formatChoices = (choices: unknown[]) =>
  `${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}`;

export const isPlainText = (name: string) => name.trim() !== "" && sanitizeText(name) === name;

export function validateName(
  kind: string,
  name: string,
  isTaken: (name: string) => boolean,
): string | undefined {
  if (!name.trim()) return `A ${kind} needs a name`;
  if (!isPlainText(name)) return `A ${kind}'s name must be plain text on one line`;
  if (isTaken(name)) return `There is already a ${kind} called ${name}`;
  return undefined;
}
