import type { KeyId } from "@earendil-works/pi-tui";
import type { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import type { RowList } from "./row-list.ts";
import { visibleText } from "./text.ts";

export const CONFIRM = "tui.select.confirm";

export type Look = { focused: boolean; spin: number; rows: number };

export type Key = { key: KeyId | typeof CONFIRM; hint: string; act(): void };

export const writeBadge = (position: string, tellAgent: Pick<FailureReports, "isOn">) =>
  [position, tellAgent.isOn() ? "tells" : "quiet"].filter(Boolean).join(" · ");

export type Panel = {
  title(): string;
  badge(): string;
  summary(): string | undefined;
  render(width: number, look: Look): string[];
  move(delta: number): boolean;
  chooseRow(row: number): boolean;
  doubleClicked(): void;
  toTop(): void;
  toBottom(): void;
  keys(): Key[];
  reload?(): void;
  busy(): boolean;
  stop(): void;
};

export abstract class RowsPanel<Row, Rows extends RowList<Row> = RowList<Row>> {
  constructor(
    protected readonly theme: Paint,
    protected readonly rows: Rows,
  ) {}

  badge(): string {
    return this.rows.position();
  }

  move(delta: number): boolean {
    return this.rows.move(delta);
  }

  chooseRow(row: number): boolean {
    return this.rows.chooseRow(row);
  }

  toTop(): void {
    this.rows.toTop();
  }

  toBottom(): void {
    this.rows.toBottom();
  }

  protected actOnChosen(act: (row: Row) => unknown): () => void {
    return () => {
      const chosen = this.rows.chosen();
      if (chosen) void act(chosen);
    };
  }
}

type Runnable = { quoteCommand(): string };

export const formatCommandHint = ({ focused }: Look, chosen: Runnable | undefined) =>
  focused && chosen ? visibleText(chosen.quoteCommand()).trim() : undefined;
