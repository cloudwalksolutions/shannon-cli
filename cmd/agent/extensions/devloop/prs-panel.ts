import type { Ask } from "./ask.ts";
import { listWithNote, type Paint } from "./frame.ts";
import { CONFIRM, type Key, type Look, type Panel } from "./panel.ts";
import { type Polling, poll } from "./poll.ts";
import { PrRows } from "./pr-rows.ts";
import type { PrsView } from "./prs.ts";
import type { PullRequests } from "./pull-requests.ts";
import { type Scopes, searchesTyped } from "./scopes.ts";

export const PRS_KEYS = {
  open: CONFIRM,
  nextScope: "s",
  newScope: "n",
  editScope: "e",
  removeScope: "d",
} as const;

export type PrsHost = {
  pullRequests: Pick<PullRequests, "list" | "open">;
  scopes: Pick<Scopes, "after" | "orFirst" | "add" | "change" | "remove" | "searchesOf">;
  ask: Ask;
  idleMs: number;
  showRunsOf(branch?: string): void;
  redraw(): void;
};

export class PrsPanel implements Panel {
  private readonly rows: PrRows;
  private shown?: string;
  private refusal?: string;
  private chose = false;
  private readonly polling: Polling;

  constructor(
    private readonly theme: Paint,
    private readonly host: PrsHost,
  ) {
    this.rows = new PrRows(theme);
    this.polling = this.poll();
  }

  title(): string {
    return `PRs · ${this.scope}`;
  }

  badge(): string {
    return this.rows.position();
  }

  summary(): string {
    return `PRs ${this.rows.summary(this.scope)}`;
  }

  render(width: number, look: Look): string[] {
    const said = this.refusal ?? this.rows.failure();
    return listWithNote(this.theme, said, { width, rows: look.rows }, (rows) =>
      this.rows.render(width, { ...look, rows, marked: this.chose }),
    );
  }

  move(delta: number): boolean {
    this.refusal = undefined;
    const moved = this.rows.move(delta);
    if (moved) this.choose();
    return moved;
  }

  chooseRow(row: number): boolean {
    const there = this.rows.chooseRow(row);
    this.choose();
    return there;
  }

  toTop(): void {
    this.rows.toTop();
    this.choose();
  }

  toBottom(): void {
    this.rows.toBottom();
    this.choose();
  }

  doubleClicked(): void {
    this.openChosen();
  }

  private openChosen(): void {
    const pr = this.rows.chosen();
    if (pr) void this.host.pullRequests.open(pr);
  }

  keys(): Key[] {
    return [
      { key: PRS_KEYS.open, hint: "open", act: () => this.openChosen() },
      { key: PRS_KEYS.nextScope, hint: "scope", act: () => this.nextScope() },
      { key: PRS_KEYS.newScope, hint: "new scope", act: () => void this.addScope() },
      { key: PRS_KEYS.editScope, hint: "edit scope", act: () => void this.editScope() },
      { key: PRS_KEYS.removeScope, hint: "delete scope", act: () => void this.removeScope() },
    ];
  }

  private async removeScope(): Promise<void> {
    const { ask, scopes } = this.host;
    const { scope } = this;
    if (!(await ask.whether(`Remove the scope ${scope}?`))) return;
    this.refusal = scopes.remove(scope);
    if (!this.refusal) this.reload();
  }

  private async editScope(): Promise<void> {
    const { ask, scopes } = this.host;
    const { scope } = this;
    const searches = await ask.for(`Searches of ${scope}, one a line`, scopes.searchesOf(scope).join("\n"));
    if (searches === undefined) return;
    this.refusal = scopes.change(scope, searchesTyped(searches));
    if (!this.refusal) this.reload();
  }

  private async addScope(): Promise<void> {
    const { ask, scopes } = this.host;
    const name = await ask.for("New scope's name");
    if (name === undefined) return;
    const searches = await ask.for(`Searches of ${name}, one a line`, "");
    if (searches === undefined) return;
    this.refusal = scopes.add(name.trim(), searchesTyped(searches));
    if (!this.refusal) this.switchTo(name.trim());
  }

  busy(): boolean {
    return false;
  }

  reload(): void {
    this.polling.restart();
  }

  stop(): void {
    this.polling.stop();
  }

  private get scope(): string {
    return this.host.scopes.orFirst(this.shown);
  }

  private nextScope(): void {
    this.switchTo(this.host.scopes.after(this.scope));
  }

  private switchTo(scope: string): void {
    this.shown = scope;
    this.reload();
  }

  private poll(): Polling {
    const { host } = this;
    const listOf = async (scope: string, signal: AbortSignal) => ({
      ...(await host.pullRequests.list(scope, signal)),
      of: scope,
    });
    return poll(
      (signal) => listOf(this.scope, signal),
      (view) => this.show(view),
      () => host.idleMs,
    );
  }

  private show(view: PrsView): void {
    this.rows.show(view);
    this.followChosen();
    this.host.redraw();
  }

  private choose(): void {
    this.chose = true;
    this.followChosen();
  }

  private followChosen(): void {
    this.host.showRunsOf(this.chose ? this.rows.chosen()?.branch : undefined);
  }
}
