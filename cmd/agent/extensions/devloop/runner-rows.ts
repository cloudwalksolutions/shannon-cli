import type { Paint } from "./frame.ts";
import { RowList } from "./row-list.ts";
import { drawStatusRow, formatSeconds } from "./status-row.ts";
import type { TestRunner } from "./test-runner.ts";

const WORDS = { loading: "No runners: add .shannon/test-runners.yaml" };

type RunnerRow = Pick<TestRunner, "name" | "status" | "elapsed" | "isQueued" | "lastMs">;

export class RunnerRows<Runner extends RunnerRow = TestRunner> extends RowList<Runner> {
  constructor(
    theme: Paint,
    private readonly runners: { all: Runner[] | undefined },
  ) {
    super(theme, (runner) => runner.name);
    this.show({ items: runners.all });
  }

  render(width: number, look: { focused: boolean; spin: number; rows: number; hint?: string }): string[] {
    this.show({ items: this.runners.all });
    const drawRow = ({ status, name }: Runner, detail: string) =>
      drawStatusRow(this.theme, { status, name, detail }, width, look.spin);
    return this.renderEach(width, look, WORDS, (runner) => drawRow(runner, this.formatTiming(runner)), look.hint);
  }

  private formatTiming(runner: Runner): string {
    const elapsed = runner.elapsed();
    if (elapsed !== undefined) return formatSeconds(elapsed, 0);
    if (runner.isQueued) return this.theme.fg("muted", "queued");
    const lastMs = runner.lastMs();
    return lastMs === undefined ? "" : formatSeconds(lastMs, 1);
  }
}
