import { replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";

export function visibleText(value: unknown): string {
  return replaceControlCharacters(stripTerminalSequences(String(value)));
}

export const isPlainText = (name: string) => name.trim() !== "" && visibleText(name) === name;
