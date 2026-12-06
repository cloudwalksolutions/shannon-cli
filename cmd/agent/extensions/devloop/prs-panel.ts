import type { Ask } from "./ask.ts";
import { listWithNote, type Paint } from "./frame.ts";
import { CONFIRM, type Key, type Look, type Panel } from "./panel.ts";
import { poll } from "./poll.ts";
import { PrRows } from "./pr-rows.ts";
import type { PrsView } from "./prs.ts";
import type { PullRequests } from "./pull-requests.ts";
import { type Scopes, searchesTyped } from "./scopes.ts";

export type PrsHost = {
  pullRequests: Pick<PullRequests, "list" | "open" | "scopes">;
  scopes: Pick<Scopes, "add" | "change" | "remove" | "searchesOf">;
  ask: Ask;
  idleMs: number;
  onChosen(branch?: string): void;
  refresh(): void;
  changed(): void;
};

export class PrsPanel implements Panel {
  private readonly rows: PrRows;
  private shown?: string;
  private refusal?: string;
  private chose = false;
  private stopPoll: () => void;

  constructor(
    private readonly theme: Paint,
    private readonly host: PrsHost,
  ) {
    this.rows = new PrRows(theme);
    this.stopPoll = this.poll();
  }

  title(): string {
    return `PRs · ${this.scope}`;
  }

  badge(): string {
    return this.rows.position();
  }

  render(width: number, look: Look): string[] {
    return listWithNote(this.theme, this.refusal, { width, rows: look.rows }, (rows) =>
      this.rows.render(width, { ...look, rows, marked: this.chose }),
    );
  }

  move(delta: number): boolean {
    this.refusal = undefined;
    const moved = this.rows.move(delta);
    if (moved) this.choose();
    return moved;
  }

  chooseRow(row: number): void {
    this.rows.chooseRow(row);
    this.choose();
  }

  toTop(): void {
    this.rows.toTop();
    this.choose();
  }

  toBottom(): void {
    this.rows.toBottom();
    this.choose();
  }

  actOnChosen(): void {
    const pr = this.rows.chosen();
    if (pr) void this.host.pullRequests.open(pr);
  }

  keys(): Key[] {
    return [
      { key: CONFIRM, hint: "open", act: () => this.actOnChosen() },
      { key: "s", hint: "scope", act: () => this.nextScope() },
      { key: "r", hint: "refresh", act: () => this.host.refresh() },
      { key: "n", hint: "new scope", act: () => void this.addScope() },
      { key: "e", hint: "edit scope", act: () => void this.editScope() },
      { key: "d", hint: "delete scope", act: () => void this.removeScope() },
    ];
  }

  private async removeScope(): Promise<void> {
    const { ask, scopes } = this.host;
    const { scope } = this;
    if (!(await ask.whether(`Remove the scope ${scope}?`))) return;
    this.refusal = scopes.remove(scope);
    if (!this.refusal) this.refresh();
  }

  private async editScope(): Promise<void> {
    const { ask, scopes } = this.host;
    const { scope } = this;
    const searches = await ask.for(`Searches of ${scope}, one a line`, scopes.searchesOf(scope).join("\n"));
    if (searches === undefined) return;
    this.refusal = scopes.change(scope, searchesTyped(searches));
    if (!this.refusal) this.refresh();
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

  refresh(): void {
    this.stopPoll();
    this.stopPoll = this.poll();
  }

  stop(): void {
    this.stopPoll();
  }

  private get scope(): string {
    const { scopes } = this.host.pullRequests;
    return this.shown !== undefined && scopes.includes(this.shown) ? this.shown : scopes[0];
  }

  private nextScope(): void {
    const { scopes } = this.host.pullRequests;
    this.switchTo(scopes[(scopes.indexOf(this.scope) + 1) % scopes.length]);
  }

  private switchTo(scope: string): void {
    this.shown = scope;
    this.refresh();
  }

  private poll(): () => void {
    const { scope, host } = this;
    return poll(
      (signal) => host.pullRequests.list(scope, signal),
      (view) => this.show(view),
      () => host.idleMs,
    );
  }

  private show(view: PrsView): void {
    this.rows.show(view);
    this.followChosen();
    this.host.changed();
  }

  private choose(): void {
    this.chose = true;
    this.followChosen();
  }

  private followChosen(): void {
    this.host.onChosen(this.chose ? this.rows.chosen()?.branch : undefined);
  }
}
