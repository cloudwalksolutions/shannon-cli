import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import type { Result, Runner } from "./runners.ts";

const WORDS = { loading: "No test runners: add .pi/test-runners.json" };

const seconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

export class TestsPanel {
  private readonly startedAt = new Map<string, number>();
  private readonly waiting = new Set<string>();
  private readonly results = new Map<string, Result>();
  private readonly list: RowList<Runner>;

  constructor(
    private readonly theme: Paint,
    runners?: Runner[],
    private readonly now: () => number = Date.now,
  ) {
    this.list = new RowList(theme, (runner) => runner.name);
    this.list.show({ items: runners });
  }

  queued(names: string[]): void {
    for (const name of names) this.waiting.add(name);
  }

  started(name: string): void {
    this.waiting.delete(name);
    this.startedAt.set(name, this.now());
  }

  stopped(name: string): void {
    this.waiting.delete(name);
    this.startedAt.delete(name);
  }

  isQueued(name: string): boolean {
    return this.waiting.has(name);
  }

  finished(name: string, result: Result): void {
    this.startedAt.delete(name);
    this.results.set(name, result);
  }

  isRunning(name: string): boolean {
    return this.startedAt.has(name);
  }

  anyRunning(): boolean {
    return this.startedAt.size > 0;
  }

  lastResult(name: string): Result | undefined {
    return this.results.get(name);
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
    return this.list.render(width, look, WORDS, (runner) => this.row(runner, width, look.spin));
  }

  private row({ name }: Runner, width: number, spin: number): string {
    const startedAt = this.startedAt.get(name);
    const result = this.results.get(name);
    const status = startedAt === undefined ? (result?.status ?? "idle") : "running";
    return spread(`${statusIcon(this.theme, status, spin)} ${name}`, this.timing(name), width);
  }

  private timing(name: string): string {
    const startedAt = this.startedAt.get(name);
    const result = this.results.get(name);
    if (startedAt !== undefined) return seconds(this.now() - startedAt, 0);
    if (this.waiting.has(name)) return this.theme.fg("muted", "queued");
    return result ? seconds(result.ms, 1) : "";
  }
}
