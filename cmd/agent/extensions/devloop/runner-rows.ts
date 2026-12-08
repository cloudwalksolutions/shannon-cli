import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import type { TestRunner } from "./test-runner.ts";

const WORDS = { loading: "No runners: add .shannon/test-runners.yaml" };

const formatSeconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

type Shown = Pick<TestRunner, "name" | "status" | "elapsed" | "isQueued" | "lastMs">;

export class RunnerRows<Runner extends Shown = TestRunner> extends RowList<Runner> {
  constructor(
    theme: Paint,
    private readonly runners: { all: Runner[] | undefined },
  ) {
    super(theme, (runner) => runner.name);
    this.show({ items: runners.all });
  }

  render(width: number, look: { focused: boolean; spin: number; rows: number; hint?: string }): string[] {
    this.show({ items: this.runners.all });
    return this.renderEach(width, look, WORDS, (runner) => this.renderRow(runner, width, look.spin), look.hint);
  }

  private renderRow(runner: Runner, width: number, spin: number): string {
    return spread(`${statusIcon(this.theme, runner.status, spin)} ${runner.name}`, this.timing(runner), width);
  }

  private timing(runner: Runner): string {
    const elapsed = runner.elapsed();
    if (elapsed !== undefined) return formatSeconds(elapsed, 0);
    if (runner.isQueued) return this.theme.fg("muted", "queued");
    const lastMs = runner.lastMs();
    return lastMs === undefined ? "" : formatSeconds(lastMs, 1);
  }
}
