import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { SPINNER, statusIcon } from "./icons.ts";
import type { Paint } from "./panel.ts";
import type { Runner } from "./runners.ts";
import { Selection } from "./selection.ts";

export type Mark = { status: "running" } | { status: "pass" | "fail"; ms: number };

export class TestsPanel {
  focused = false;
  private runners?: Runner[];
  private readonly marks = new Map<string, Mark>();
  private frame = 0;
  private readonly selection = new Selection<Runner>((runner) => runner.name);

  constructor(private readonly theme: Paint) {}

  show(runners: Runner[]): void {
    this.runners = runners;
    this.selection.set(runners);
  }

  mark(name: string, mark: Mark): void {
    this.marks.set(name, mark);
  }

  move(delta: number): void {
    this.selection.move(delta);
  }

  chosen(): Runner | undefined {
    return this.selection.chosen();
  }

  tick(): void {
    this.frame = (this.frame + 1) % SPINNER.length;
  }

  render(width: number): string[] {
    if (!this.runners) return [this.note("No test runners: add .pi/test-runners.json", width)];
    return this.runners.map((runner) => {
      const line = this.row(runner, width);
      return this.focused && runner === this.chosen() ? this.theme.bg("selectedBg", line) : line;
    });
  }

  invalidate(): void {}

  private row({ name }: Runner, width: number): string {
    const mark = this.marks.get(name);
    const left = truncateToWidth(`${statusIcon(this.theme, mark?.status ?? "idle", this.frame)} ${name}`, width);
    if (!mark || mark.status === "running") return left;
    const took = `${(mark.ms / 1000).toFixed(1)}s`;
    const gap = width - visibleWidth(left) - visibleWidth(took);
    return gap > 0 ? `${left}${" ".repeat(gap)}${took}` : left;
  }

  private note(text: string, width: number): string {
    return truncateToWidth(this.theme.fg("muted", text), width);
  }
}
