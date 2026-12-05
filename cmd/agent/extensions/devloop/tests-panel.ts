import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import type { Result, Runner } from "./runners.ts";

const WORDS = { loading: "No test runners: add .pi/test-runners.json" };

export class TestsPanel {
  private readonly running = new Set<string>();
  private readonly results = new Map<string, Result>();
  private readonly list: RowList<Runner>;

  constructor(
    private readonly theme: Paint,
    runners?: Runner[],
  ) {
    this.list = new RowList(theme, (runner) => runner.name);
    this.list.show({ items: runners });
  }

  started(name: string): void {
    this.running.add(name);
  }

  finished(name: string, result: Result): void {
    this.running.delete(name);
    this.results.set(name, result);
  }

  isRunning(name: string): boolean {
    return this.running.has(name);
  }

  anyRunning(): boolean {
    return this.running.size > 0;
  }

  lastResult(name: string): Result | undefined {
    return this.results.get(name);
  }

  move(delta: number): void {
    this.list.move(delta);
  }

  chosen(): Runner | undefined {
    return this.list.chosen();
  }

  render(width: number, look: { focused: boolean; spin: number; rows: number }): string[] {
    return this.list.render(width, look, WORDS, (runner) => this.row(runner, width, look.spin));
  }

  private row({ name }: Runner, width: number, spin: number): string {
    const running = this.running.has(name);
    const result = this.results.get(name);
    const status = running ? "running" : (result?.status ?? "idle");
    const left = truncateToWidth(`${statusIcon(this.theme, status, spin)} ${name}`, width);
    if (running || !result) return left;
    const took = `${(result.ms / 1000).toFixed(1)}s`;
    const gap = width - visibleWidth(left) - visibleWidth(took);
    return gap > 0 ? `${left}${" ".repeat(gap)}${took}` : left;
  }
}
