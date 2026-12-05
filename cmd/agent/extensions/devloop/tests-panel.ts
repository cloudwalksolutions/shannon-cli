import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { note, type Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import type { Result, Runner } from "./runners.ts";
import { Selection } from "./selection.ts";

export class TestsPanel {
  private readonly running = new Set<string>();
  private readonly results = new Map<string, Result>();
  private readonly selection = new Selection<Runner>((runner) => runner.name);

  constructor(
    private readonly theme: Paint,
    private readonly runners?: Runner[],
  ) {
    this.selection.set(runners ?? []);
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
    this.selection.move(delta);
  }

  chosen(): Runner | undefined {
    return this.selection.chosen();
  }

  render(width: number, { focused, spin, rows }: { focused: boolean; spin: number; rows: number }): string[] {
    if (!this.runners) return [note(this.theme, "No test runners: add .pi/test-runners.json", width)];
    return this.selection.inView(rows).map((runner) => {
      const line = this.row(runner, width, spin);
      return focused && runner === this.chosen() ? this.theme.bg("selectedBg", line) : line;
    });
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
