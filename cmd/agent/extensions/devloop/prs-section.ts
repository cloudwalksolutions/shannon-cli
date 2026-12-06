import type { Paint } from "./frame.ts";
import { poll } from "./poll.ts";
import type { Pr, PrsView } from "./prs.ts";
import { PrsPanel } from "./prs-panel.ts";
import { CONFIRM, type Key, type Look, type Section } from "./section.ts";

export type PrsHost = {
  loadPrs(scope: string, signal: AbortSignal): Promise<PrsView>;
  openPr(pr: Pr): void;
  scopes: string[];
  idleMs: number;
  onChosen(branch?: string): void;
  refresh(): void;
  changed(): void;
};

export class PrsSection implements Section {
  private readonly panel: PrsPanel;
  private scopeAt = 0;
  private chose = false;
  private stopPoll: () => void;

  constructor(
    theme: Paint,
    private readonly host: PrsHost,
  ) {
    this.panel = new PrsPanel(theme);
    this.stopPoll = this.poll();
  }

  title(): string {
    return `PRs · ${this.scope}`;
  }

  badge(): string {
    return this.panel.position();
  }

  render(width: number, look: Look): string[] {
    return this.panel.render(width, { ...look, marked: this.chose });
  }

  move(delta: number): boolean {
    const moved = this.panel.move(delta);
    if (moved) this.choose();
    return moved;
  }

  chooseRow(row: number): void {
    this.panel.chooseRow(row);
    this.choose();
  }

  toTop(): void {
    this.panel.toTop();
    this.choose();
  }

  toBottom(): void {
    this.panel.toBottom();
    this.choose();
  }

  keys(): Key[] {
    return [
      { key: CONFIRM, hint: "open", act: () => this.openChosen() },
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
    return this.host.scopes[this.scopeAt];
  }

  private openChosen(): void {
    const pr = this.panel.chosen();
    if (pr) this.host.openPr(pr);
  }

  private nextScope(): void {
    this.scopeAt = (this.scopeAt + 1) % this.host.scopes.length;
    this.refresh();
  }

  private poll(): () => void {
    const { scope, host } = this;
    return poll(
      (signal) => host.loadPrs(scope, signal),
      (view) => this.show(view),
      () => host.idleMs,
    );
  }

  private show(view: PrsView): void {
    this.panel.show(view);
    this.followChosen();
    this.host.changed();
  }

  private choose(): void {
    this.chose = true;
    this.followChosen();
  }

  private followChosen(): void {
    this.host.onChosen(this.chose ? this.panel.chosen()?.branch : undefined);
  }
}
