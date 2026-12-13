import type { Paint } from "./frame.ts";
import { RowList } from "./row-list.ts";
import { drawStatusRow, formatSeconds } from "./status-row.ts";
import type { TestRunner } from "./test-runner.ts";

const MESSAGES = { loading: "No runners: add .shannon/test-runners.yaml" };

type RunnerRow = Pick<
  TestRunner,
  "name" | "status" | "readElapsedMs" | "isQueued" | "readLastMs" | "isOnOlderDefinition"
>;

export class RunnerRows<Row extends RunnerRow = TestRunner> extends RowList<Row> {
  constructor(
    theme: Paint,
    private readonly runners: { all: Row[] | undefined },
  ) {
    super(theme, (runner) => runner.name);
    this.show({ items: runners.all });
  }

  render(
    width: number,
    look: {
      focused: boolean;
      spin: number;
      rows: number;
      hint?: string;
      isTelling?: (row: Row) => boolean;
    },
  ): string[] {
    this.show({ items: this.runners.all });
    const drawRow = (runner: Row, detail: string) => {
      const { status, name } = runner;
      return drawStatusRow(
        this.theme,
        { status, name, detail, isTelling: look.isTelling?.(runner) },
        width,
        look.spin,
      );
    };
    return this.renderRows(
      width,
      look,
      MESSAGES,
      (runner) => drawRow(runner, this.formatDetail(runner)),
      look.hint,
    );
  }

  private formatDetail(runner: Row): string {
    const timing = this.formatTiming(runner);
    return runner.isOnOlderDefinition ? `${timing} · older` : timing;
  }

  private formatTiming(runner: Row): string {
    const elapsedMs = runner.readElapsedMs();
    if (elapsedMs !== undefined) return formatSeconds(elapsedMs, 0);
    if (runner.isQueued) return this.theme.fg("muted", "queued");
    const lastMs = runner.readLastMs();
    return lastMs === undefined ? "" : formatSeconds(lastMs, 1);
  }
}
