import type { Runner } from "./runners.ts";

const TAIL_LINES = 40;

export function describeFailure(runner: Runner, output: string): string {
  const tail = output.trimEnd().split("\n").slice(-TAIL_LINES);
  return [`Test runner ${runner.name} failed: ${runner.command.join(" ")}`, "", ...tail].join("\n");
}
