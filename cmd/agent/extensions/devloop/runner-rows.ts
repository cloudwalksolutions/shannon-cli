import type { Paint } from "./frame.ts";
import { type Described, formatSeconds, ItemRows } from "./item-rows.ts";
import type { TestRunner } from "./test-runner.ts";

const WORDS = { loading: "No runners: add .shannon/test-runners.yaml" };

type Shown = Pick<TestRunner, "name" | "status" | "elapsed" | "isQueued" | "lastMs">;

function describeTiming(runner: Shown, theme: Paint): string {
  const elapsed = runner.elapsed();
  if (elapsed !== undefined) return formatSeconds(elapsed, 0);
  if (runner.isQueued) return theme.fg("muted", "queued");
  const lastMs = runner.lastMs();
  return lastMs === undefined ? "" : formatSeconds(lastMs, 1);
}

const describe = (runner: Shown, theme: Paint): Described => ({
  icon: runner.status,
  beside: describeTiming(runner, theme),
});

export class RunnerRows<Runner extends Shown = TestRunner> extends ItemRows<Runner> {
  constructor(theme: Paint, runners: { all: Runner[] | undefined }) {
    super(theme, runners, WORDS, describe);
  }
}
