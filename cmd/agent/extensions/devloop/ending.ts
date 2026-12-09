import { sanitizeText } from "./text.ts";

const TAIL_LINES = 40;

const TAIL_CHARACTERS = 4000;

export type Exit = { code?: number; signal?: string };

export function describeExit({ code, signal }: Exit): string {
  if (signal) return ` was stopped by ${signal}`;
  return code === undefined ? "" : ` exited with ${code}`;
}

export function appendOutputTail(message: string, output: string): string {
  const lines = output.trimEnd().split(/\r?\n/).slice(-TAIL_LINES).map(sanitizeText);
  return [message, "", lines.join("\n").slice(-TAIL_CHARACTERS)].join("\n");
}
