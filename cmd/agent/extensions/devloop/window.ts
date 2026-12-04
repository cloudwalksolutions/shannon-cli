import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, matchesKey, type OverlayHandle, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { poll } from "./feed.ts";
import { frame } from "./frame.ts";
import { type Paint, RunsPanel, type RunsView } from "./panel.ts";
import { PrsPanel, type PrsView } from "./prs-panel.ts";
import type { Pr } from "./prs.ts";

const SPIN_MS = 80;

type Rendering = { requestRender(): void };

export type Docked = { resizeTo(widthPercent: number): void; answer(data: string): boolean };

export type Feeds = {
  prs(scope: string): Promise<PrsView>;
  runs(branch?: string): Promise<RunsView>;
  open(pr: Pr): void;
};

export type WindowOptions = { everyMs: number; scopes: string[] };

export class DevloopWindow implements Component {
  handle?: OverlayHandle;
  private readonly prs: PrsPanel;
  private readonly panel: RunsPanel;
  private title = "Runs";
  private section: "prs" | "runs" = "prs";
  private prsHeight = 0;
  private running = false;
  private dragging = false;
  private draggedTo?: number;
  private stopPrs: () => void;
  private scopeIndex = 0;
  private stopRuns: () => void;
  private followed?: string;
  private readonly spinner: ReturnType<typeof setInterval>;

  constructor(
    private readonly tui: Rendering,
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    private readonly feeds: Feeds,
    private readonly options: WindowOptions,
    private readonly dock: Docked,
  ) {
    this.prs = new PrsPanel(theme);
    this.panel = new RunsPanel(theme);
    this.stopPrs = this.pollPrs();
    this.stopRuns = this.pollRuns();
    this.spinner = setInterval(() => this.spin(), SPIN_MS);
  }

  private get scope(): string {
    return this.options.scopes[this.scopeIndex];
  }

  render(width: number): string[] {
    const focused = this.handle?.isFocused() ?? false;
    this.prs.focused = focused && this.section === "prs";
    this.panel.focused = focused && this.section === "runs";
    const prs = frame(this.theme, `PRs · ${this.scope}`, this.prs.render(width - 4), width, this.prs.focused);
    this.prsHeight = prs.length;
    return [...prs, ...frame(this.theme, this.title, this.panel.render(width - 4), width, this.panel.focused)];
  }

  handleInput(data: string): void {
    const { keybindings } = this;
    const chosen = this.section === "prs" ? this.prs : this.panel;
    if (this.dock.answer(data)) return;
    if (keybindings.matches(data, "tui.select.cancel")) this.handle?.unfocus();
    else if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) chosen.move(1);
    else if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) chosen.move(-1);
    else if (this.section === "prs" && keybindings.matches(data, "tui.select.confirm")) this.openChosen();
    else if (this.section === "prs" && matchesKey(data, "s")) this.nextScope();
    else return;
    this.follow();
    this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button" | "x" | "y" | "screenX" | "width">) {
    if (this.dragging) return this.drag(event);
    if (event.type !== "press" || event.button !== "left") return undefined;
    if (event.x === 0) {
      this.dragging = true;
      return { capture: true };
    }
    this.section = event.y < this.prsHeight ? "prs" : "runs";
    this.handle?.focus();
    return { focus: true };
  }

  nextSection(): void {
    this.section = this.section === "prs" ? "runs" : "prs";
    this.tui.requestRender();
  }

  invalidate(): void {
    this.prs.invalidate();
    this.panel.invalidate();
  }

  stop(): void {
    this.stopPrs();
    this.stopRuns();
    clearInterval(this.spinner);
  }

  private showPrs(view: PrsView): void {
    this.prs.show(view);
    this.follow();
    this.tui.requestRender();
  }

  private nextScope(): void {
    this.scopeIndex = (this.scopeIndex + 1) % this.options.scopes.length;
    this.stopPrs();
    this.stopPrs = this.pollPrs();
  }

  private pollPrs(): () => void {
    const { scope } = this;
    return poll(() => this.feeds.prs(scope), (view) => this.showPrs(view), this.options.everyMs);
  }

  private openChosen(): void {
    const pr = this.prs.chosen();
    if (pr) this.feeds.open(pr);
  }

  private follow(): void {
    const branch = this.prs.chosen()?.branch;
    if (branch === this.followed) return;
    this.followed = branch;
    this.stopRuns();
    this.stopRuns = this.pollRuns();
  }

  private pollRuns(): () => void {
    const branch = this.followed;
    return poll(() => this.feeds.runs(branch), (view) => this.show(view), this.options.everyMs);
  }

  private show(view: RunsView): void {
    this.panel.show(view);
    this.title = view.branch ? `Runs · ${view.branch}` : "Runs";
    this.running = view.runs?.some((run) => run.status === "running") ?? false;
    this.tui.requestRender();
  }

  private drag({ type, x, screenX, width }: Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">) {
    const terminalWidth = screenX - x + width;
    if (type === "drag") this.draggedTo = ((terminalWidth - screenX) / terminalWidth) * 100;
    if (type === "release") {
      this.dragging = false;
      if (this.draggedTo !== undefined) this.dock.resizeTo(this.draggedTo);
      this.draggedTo = undefined;
    }
    return { handled: true };
  }

  private spin(): void {
    if (!this.running) return;
    this.panel.tick();
    this.tui.requestRender();
  }
}
