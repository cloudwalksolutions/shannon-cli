import { matchesKey } from "@earendil-works/pi-tui";
import { poll } from "./feed.ts";
import type { Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { PrsPanel } from "./prs-panel.ts";
import type { Look, Section } from "./section.ts";

export type PrsHost = {
  loadPrs(scope: string, signal: AbortSignal): Promise<PrsView>;
  openPr(pr: Pr): void;
  scopes: string[];
  idleMs: number;
  onChosen(branch?: string): void;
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

  render(width: number, look: Look): string[] {
    return this.panel.render(width, look);
  }

  move(delta: number): void {
    this.panel.move(delta);
    this.chose = true;
    this.followChosen();
  }

  confirm(): void {
    const pr = this.panel.chosen();
    if (pr) this.host.openPr(pr);
  }

  handleKey(data: string): boolean {
    if (!matchesKey(data, "s")) return false;
    this.scopeAt = (this.scopeAt + 1) % this.host.scopes.length;
    this.stopPoll();
    this.stopPoll = this.poll();
    return true;
  }

  stop(): void {
    this.stopPoll();
  }

  private get scope(): string {
    return this.host.scopes[this.scopeAt];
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

  private followChosen(): void {
    this.host.onChosen(this.chose ? this.panel.chosen()?.branch : undefined);
  }
}
