import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import type { Runner } from "./runners.ts";
import type { RunnerState, TestRunners } from "./test-runners.ts";

const WORDS = { loading: "No test runners: add .pi/test-runners.json" };

const seconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

export class RunnerRows {
  private readonly list: RowList<Runner>;

  constructor(
    private readonly theme: Paint,
    private readonly runners: Pick<TestRunners, "all" | "stateOf">,
    private readonly now: () => number = Date.now,
  ) {
    this.list = new RowList(theme, (runner) => runner.name);
    this.list.show({ items: runners.all });
  }

  position(): string {
    return this.list.position();
  }

  move(delta: number): boolean {
    return this.list.move(delta);
  }

  chooseRow(row: number): void {
    this.list.chooseRow(row);
  }

  toTop(): void {
    this.list.toTop();
  }

  toBottom(): void {
    this.list.toBottom();
  }

  chosen(): Runner | undefined {
    return this.list.chosen();
  }

  render(width: number, look: { focused: boolean; spin: number; rows: number }): string[] {
    this.list.show({ items: this.runners.all });
    return this.list.render(width, look, WORDS, (runner) => this.row(runner, width, look.spin));
  }

  private row({ name }: Runner, width: number, spin: number): string {
    const state = this.runners.stateOf(name);
    const status = state.startedAt === undefined ? (state.last?.status ?? "idle") : "running";
    return spread(`${statusIcon(this.theme, status, spin)} ${name}`, this.timing(state), width);
  }

  private timing({ startedAt, queued, last }: RunnerState): string {
    if (startedAt !== undefined) return seconds(this.now() - startedAt, 0);
    if (queued) return this.theme.fg("muted", "queued");
    return last ? seconds(last.ms, 1) : "";
  }
}
