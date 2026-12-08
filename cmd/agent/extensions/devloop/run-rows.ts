import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import { type Run, type RunsView, worstStatusNow } from "./runs.ts";

type Look = { focused: boolean; spin: number; rows: number; isWatched?(run: Run): boolean };

const MINUTE = 60_000;

const AGES: [atLeast: number, unit: string][] = [
  [24 * 60 * MINUTE, "d"],
  [60 * MINUTE, "h"],
  [MINUTE, "m"],
];

function formatAge(ms: number): string {
  const [size, unit] = AGES.find(([atLeast]) => ms >= atLeast) ?? [];
  return size ? `${Math.floor(ms / size)}${unit}` : "now";
}

export class RunRows extends RowList<Run> {
  private branch = "";

  constructor(
    theme: Paint,
    private readonly now: () => number = Date.now,
  ) {
    super(theme, (run) => run.id);
  }

  show({ branch, ...listing }: RunsView): void {
    this.branch = branch;
    super.show({ ...listing, of: branch });
  }

  summary(): string {
    return this.summaryOf((runs) => `${statusIcon(this.theme, worstStatusNow(runs) ?? "idle", 0)} ${this.branch}`);
  }

  render(width: number, look: Look): string[] {
    const { branch } = this;
    const words = { loading: `Loading runs for ${branch}…`, empty: `No runs for ${branch}` };
    return this.renderEach(width, look, words, (run) => this.renderRow(run, width, look));
  }

  private renderRow(run: Run, width: number, { spin, isWatched }: Look): string {
    const muted = (text: string) => this.theme.fg("muted", text);
    const title = run.title ? muted(` ${run.title}`) : "";
    const watching = isWatched?.(run) ? muted(" · watching") : "";
    const age = run.started === undefined ? "" : muted(formatAge(this.now() - run.started));
    return spread(`${statusIcon(this.theme, run.status, spin)} ${run.name}${watching}${title}`, age, width);
  }
}
