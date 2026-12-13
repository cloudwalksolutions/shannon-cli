import { justifyRow, type Paint } from "./frame.ts";
import { drawStatusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import { findWorstStatus, type Run, type RunsView } from "./runs.ts";
import { drawRowName } from "./status-row.ts";

type Look = {
  focused: boolean;
  spin: number;
  rows: number;
  isWatched?(run: Run): boolean;
  isTelling?(run: Run): boolean;
};

const MINUTE_MS = 60_000;

const AGE_UNITS: [minMs: number, unit: string][] = [
  [24 * 60 * MINUTE_MS, "d"],
  [60 * MINUTE_MS, "h"],
  [MINUTE_MS, "m"],
];

function formatAge(ms: number): string {
  const [unitMs, unit] = AGE_UNITS.find(([minMs]) => ms >= minMs) ?? [];
  return unitMs ? `${Math.floor(ms / unitMs)}${unit}` : "now";
}

export type RunRowLook = {
  width: number;
  spin: number;
  now: number;
  isWatched: boolean;
  isTelling?: boolean;
  indent?: string;
};

export function formatRunRow(theme: Paint, run: Run, look: RunRowLook): string {
  const { width, spin, now, isWatched, isTelling, indent = "" } = look;
  const mute = (text: string) => theme.fg("muted", text);
  const title = run.title ? mute(` ${run.title}`) : "";
  const watchLabel = isWatched ? mute(" · watching") : "";
  const age = run.started === undefined ? "" : mute(formatAge(now - run.started));
  const name = drawRowName(theme, run.name, isTelling);
  return justifyRow(
    `${indent}${drawStatusIcon(theme, run.status, spin)} ${name}${watchLabel}${title}`,
    age,
    width,
  );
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
    super.show({ ...listing, source: branch });
  }

  summary(): string {
    return this.summarize(
      (runs) => `${drawStatusIcon(this.theme, findWorstStatus(runs) ?? "idle", 0)} ${this.branch}`,
    );
  }

  render(width: number, look: Look): string[] {
    const { branch } = this;
    const messages = { loading: `Loading runs for ${branch}…`, empty: `No runs for ${branch}` };
    return this.renderRows(width, look, messages, (run) => this.renderRow(run, width, look));
  }

  private renderRow(run: Run, width: number, { spin, isWatched, isTelling }: Look): string {
    const now = this.now();
    return formatRunRow(this.theme, run, {
      width,
      spin,
      now,
      isWatched: isWatched?.(run) ?? false,
      isTelling: isTelling?.(run),
    });
  }
}
