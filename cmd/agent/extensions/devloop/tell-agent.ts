import type { Runner } from "./runners.ts";
import type { Run } from "./runs.ts";

const TAIL_LINES = 40;

export function describeRunFailure(run: Run, branch: string): string {
  const failed = `Pipeline run ${run.name} failed on ${branch}`;
  return run.url ? `${failed}: ${run.url}` : failed;
}

export function describeTestFailure(runner: Runner, output: string): string {
  const tail = output.trimEnd().split("\n").slice(-TAIL_LINES);
  return [`Test runner ${runner.name} failed: ${runner.command.join(" ")}`, "", ...tail].join("\n");
}
