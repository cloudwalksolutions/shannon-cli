import type { Prompts } from "./ask.ts";
import type { Paint } from "./frame.ts";
import { CONFIRM, type Key, type Look, type Panel, RowsPanel } from "./panel.ts";
import { type Polling, poll } from "./poll.ts";
import { PrRows } from "./pr-rows.ts";
import type { Pr, PrsView } from "./prs.ts";
import type { PullRequests } from "./pull-requests.ts";
import { parseSearches, type Scopes } from "./scopes.ts";

export const PRS_KEYS = {
  open: CONFIRM,
  nextScope: "s",
  newScope: "n",
  editScope: "e",
  removeScope: "d",
} as const;

export type PrsHost = {
  pullRequests: Pick<PullRequests, "list" | "open">;
  scopes: Pick<Scopes, "findNext" | "resolveName" | "add" | "change" | "remove" | "listSearches">;
  prompts: Prompts;
  idleMs: number;
  showRuns(branch?: string): void;
  redraw(): void;
};

export class PrsPanel extends RowsPanel<Pr, PrRows> implements Panel {
  private shownScope?: string;
  private hasChosen = false;
  private readonly polling: Polling;

  constructor(
    theme: Paint,
    private readonly host: PrsHost,
  ) {
    super(theme, new PrRows(theme));
    this.polling = this.startPoll();
  }

  title(): string {
    return `PRs · ${this.scope}`;
  }

  summary(): string {
    return `PRs ${this.rows.summary(this.scope)}`;
  }

  render(width: number, look: Look): string[] {
    return this.rows.render(width, { ...look, isChosenMarked: this.hasChosen });
  }

  move(delta: number): boolean {
    const moved = super.move(delta);
    if (moved) this.markChosen();
    return moved;
  }

  chooseRow(row: number): boolean {
    const exists = super.chooseRow(row);
    this.markChosen();
    return exists;
  }

  moveToTop(): void {
    super.moveToTop();
    this.markChosen();
  }

  moveToBottom(): void {
    super.moveToBottom();
    this.markChosen();
  }

  handleDoubleClick(): void {
    this.openChosen();
  }

  private openChosen(): void {
    const pr = this.rows.chosen();
    if (pr) void this.host.pullRequests.open(pr);
  }

  keys(): Key[] {
    return [
      { key: PRS_KEYS.open, hint: "open", act: () => this.openChosen() },
      { key: PRS_KEYS.nextScope, hint: "scope", act: () => this.showNextScope() },
      { key: PRS_KEYS.newScope, hint: "new scope", act: () => void this.addScope() },
      { key: PRS_KEYS.editScope, hint: "edit scope", act: () => void this.editScope() },
      { key: PRS_KEYS.removeScope, hint: "delete scope", act: () => void this.removeScope() },
    ];
  }

  private async removeScope(): Promise<void> {
    const { prompts, scopes } = this.host;
    const { scope } = this;
    if (!(await prompts.confirm(`Remove the scope ${scope}?`))) return;
    const refusal = scopes.remove(scope);
    this.rows.setNote(refusal);
    if (!refusal) this.refresh();
  }

  private async editScope(): Promise<void> {
    const { prompts, scopes } = this.host;
    const { scope } = this;
    const searches = await prompts.askText(`Searches of ${scope}, one a line`, scopes.listSearches(scope).join("\n"));
    if (searches === undefined) return;
    const refusal = scopes.change(scope, parseSearches(searches));
    this.rows.setNote(refusal);
    if (!refusal) this.refresh();
  }

  private async addScope(): Promise<void> {
    const { prompts, scopes } = this.host;
    const name = await prompts.askText("New scope's name");
    if (name === undefined) return;
    const searches = await prompts.askText(`Searches of ${name}, one a line`, "");
    if (searches === undefined) return;
    const refusal = scopes.add(name.trim(), parseSearches(searches));
    this.rows.setNote(refusal);
    if (!refusal) this.showScope(name.trim());
  }

  isBusy(): boolean {
    return false;
  }

  refresh(): void {
    this.polling.restart();
  }

  close(): void {
    this.polling.stop();
  }

  private get scope(): string {
    return this.host.scopes.resolveName(this.shownScope);
  }

  private showNextScope(): void {
    this.showScope(this.host.scopes.findNext(this.scope));
  }

  private showScope(scope: string): void {
    this.shownScope = scope;
    this.refresh();
  }

  private startPoll(): Polling {
    const { host } = this;
    const listScope = async (scope: string, signal: AbortSignal) => ({
      ...(await host.pullRequests.list(scope, signal)),
      source: scope,
    });
    return poll(
      (signal) => listScope(this.scope, signal),
      (view) => this.show(view),
      () => host.idleMs,
    );
  }

  private show(view: PrsView): void {
    this.rows.show(view);
    this.showChosenRuns();
    this.host.redraw();
  }

  private markChosen(): void {
    this.hasChosen = true;
    this.showChosenRuns();
  }

  private showChosenRuns(): void {
    this.host.showRuns(this.hasChosen ? this.rows.chosen()?.branch : undefined);
  }
}
