import { visibleText } from "./text.ts";

const TAIL_LINES = 40;

const TAIL_CHARACTERS = 4000;

export type Ending = { code?: number; signal?: string };

export function describeEnding({ code, signal }: Ending): string {
  if (signal) return ` was stopped by ${signal}`;
  return code === undefined ? "" : ` exited with ${code}`;
}

export function reportWithItsLastOutput(said: string, output: string): string {
  const lines = output.trimEnd().split(/\r?\n/).slice(-TAIL_LINES).map(visibleText);
  return [said, "", lines.join("\n").slice(-TAIL_CHARACTERS)].join("\n");
}
