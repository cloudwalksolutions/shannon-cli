import type { Paint } from "./frame.ts";
import { poll } from "./poll.ts";
import { PrRows } from "./pr-rows.ts";
import type { PrsView } from "./prs.ts";
import type { PullRequests } from "./pull-requests.ts";
import { CONFIRM, type Key, type Look, type Section } from "./section.ts";

export type PrsHost = {
  pullRequests: Pick<PullRequests, "list" | "open" | "scopes">;
  idleMs: number;
  onChosen(branch?: string): void;
  refresh(): void;
  changed(): void;
};

export class PrsSection implements Section {
  private readonly rows: PrRows;
  private scopeAt = 0;
  private chose = false;
  private stopPoll: () => void;

  constructor(
    theme: Paint,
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
    return this.rows.render(width, { ...look, marked: this.chose });
  }

  move(delta: number): boolean {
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
    ];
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
    return this.host.pullRequests.scopes[this.scopeAt];
  }

  private nextScope(): void {
    this.scopeAt = (this.scopeAt + 1) % this.host.pullRequests.scopes.length;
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
