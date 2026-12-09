import type { Ask } from "./ask.ts";
import type { FailureReports } from "./failure-reports.ts";
import type { Paint } from "./frame.ts";
import type { ItemRows } from "./item-rows.ts";
import type { Output } from "./output.ts";
import { type Key, type Look, type Panel, writeBadge } from "./panel.ts";
import { visibleText } from "./text.ts";

type Listed = { name: string; quoteCommand(): string; watchOutput(watch: (soFar: string) => void): () => void };

export type KeptListHost = {
  reports: FailureReports;
  showOutput(title: string, text: string, onClose: () => void): Output;
  ask: Ask;
};

export abstract class KeptListPanel<Item extends Listed> implements Panel {
  constructor(
    protected readonly theme: Paint,
    protected readonly rows: ItemRows<Item>,
    private readonly shared: KeptListHost,
  ) {}

  abstract title(): string;
  abstract summary(): string | undefined;
  abstract keys(): Key[];
  abstract busy(): boolean;
  abstract stop(): void;
  protected abstract readOutputOf(item: Item): string | undefined;

  badge(): string {
    return writeBadge(this.rows.position(), this.shared.reports);
  }

  render(width: number, look: Look): string[] {
    const chosen = this.rows.chosen();
    const wouldRun = look.focused && chosen ? visibleText(chosen.quoteCommand()).trim() : undefined;
    return this.rows.render(width, { ...look, hint: this.hintInsteadFor(chosen) ?? wouldRun });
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

  doubleClicked(): void {
    this.showChosenOutput();
  }

  protected hintInsteadFor(_chosen: Item | undefined): string | undefined {
    return undefined;
  }

  protected actOnChosen(act: (item: Item) => unknown): () => void {
    return () => {
      const chosen = this.rows.chosen();
      if (chosen) void act(chosen);
    };
  }

  protected showChosenOutput(): void {
    const item = this.rows.chosen();
    const output = item && this.readOutputOf(item);
    if (!item || output === undefined) return;
    const shown = this.shared.showOutput(`${item.name} output`, output, () => stopWatching());
    const stopWatching = item.watchOutput((soFar) => shown.setText(soFar));
  }

  protected async removeOnceConfirmed(what: string, item: Item, remove: (item: Item) => string | undefined) {
    if (!(await this.shared.ask.whether(`Remove the ${what} ${item.name}?`))) return;
    this.rows.say(remove(item));
  }
}
