import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import { type Run, type RunsView, worstStatusNow } from "./runs.ts";

type Look = { focused: boolean; spin: number; rows: number; watched?: string };

const MINUTE = 60_000;

const AGES: [atLeast: number, unit: string][] = [
  [24 * 60 * MINUTE, "d"],
  [60 * MINUTE, "h"],
  [MINUTE, "m"],
];

function ago(ms: number): string {
  const [size, unit] = AGES.find(([atLeast]) => ms >= atLeast) ?? [];
  return size ? `${Math.floor(ms / size)}${unit}` : "now";
}

export class RunRows {
  private branch = "";
  private readonly list: RowList<Run>;

  constructor(
    private readonly theme: Paint,
    private readonly now: () => number = Date.now,
  ) {
    this.list = new RowList(theme, (run) => run.id);
  }

  show({ branch, ...listing }: RunsView): void {
    this.branch = branch;
    this.list.show(listing);
  }

  summary(): string {
    return this.list.summary((runs) => `${statusIcon(this.theme, worstStatusNow(runs) ?? "idle", 0)} ${this.branch}`);
  }

  failure(): string | undefined {
    return this.list.failure();
  }

  position(): string {
    return this.list.position();
  }

  move(delta: number): boolean {
    return this.list.move(delta);
  }

  chooseRow(row: number): boolean {
    return this.list.chooseRow(row);
  }

  toTop(): void {
    this.list.toTop();
  }

  toBottom(): void {
    this.list.toBottom();
  }

  chosen(): Run | undefined {
    return this.list.chosen();
  }

  render(width: number, look: Look): string[] {
    const { branch } = this;
    const words = { loading: `Loading runs for ${branch}…`, empty: `No runs for ${branch}` };
    return this.list.render(width, look, words, (run) => this.row(run, width, look));
  }

  private row(run: Run, width: number, { spin, watched }: Look): string {
    const muted = (text: string) => this.theme.fg("muted", text);
    const title = run.title ? muted(` ${run.title}`) : "";
    const watching = run.id === watched ? muted(" · watching") : "";
    const age = run.started === undefined ? "" : muted(ago(this.now() - run.started));
    return spread(`${statusIcon(this.theme, run.status, spin)} ${run.name}${watching}${title}`, age, width);
  }
}
