import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, matchesKey, type OverlayHandle, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { frame, type Paint } from "./frame.ts";
import { type PrsHost, PrsSection } from "./prs-section.ts";
import type { Runner } from "./runners.ts";
import { type RunsHost, RunsSection } from "./runs-section.ts";
import type { Section } from "./section.ts";
import { type TestsHost, TestsSection } from "./tests-section.ts";

const SPIN_MS = 80;

const MAX_ROWS_EACH = 8;

type Rendering = { requestRender(): void; terminal: { rows: number } };

type Docked = {
  resizeTo(widthPercent: number): void;
  handleDockKey(data: string): boolean;
  showOutput(title: string, text: string): void;
};

export type Actions = Pick<PrsHost, "loadPrs" | "openPr"> &
  Pick<RunsHost, "loadRuns" | "notify" | "tell"> &
  Pick<TestsHost, "runTest">;

export type TellAgent = { tests: boolean; runs: boolean };

export type WindowOptions = {
  idleMs: number;
  watchMs: number;
  scopes: string[];
  runners?: Runner[];
  tellAgent: TellAgent;
  onTellAgent(tellAgent: TellAgent): void;
};

export class DevloopWindow implements Component {
  handle?: Pick<OverlayHandle, "focus" | "unfocus" | "isFocused">;
  private readonly runs: RunsSection;
  private readonly tests: TestsSection;
  private readonly sections: Section[];
  private tellAgent: TellAgent;
  private at = 0;
  private bottoms: number[] = [];
  private spin = 0;
  private dragging = false;
  private draggedTo?: number;
  private readonly spinner: ReturnType<typeof setInterval>;

  constructor(
    private readonly tui: Rendering,
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    actions: Actions,
    private readonly options: WindowOptions,
    private readonly dock: Docked,
  ) {
    const shared = { ...actions, ...options, changed: () => tui.requestRender() };
    this.tellAgent = options.tellAgent;
    const prs = new PrsSection(theme, { ...shared, onChosen: (branch) => this.runs.follow(branch) });
    this.runs = new RunsSection(theme, {
      ...shared,
      tellAgent: options.tellAgent.runs,
      onTellAgent: (runs) => this.rememberTellAgent({ runs }),
    });
    this.tests = new TestsSection(theme, {
      ...shared,
      showOutput: (title, text) => dock.showOutput(title, text),
      tellAgent: options.tellAgent.tests,
      onTellAgent: (tests) => this.rememberTellAgent({ tests }),
    });
    this.sections = [prs, this.runs, this.tests];
    this.spinner = setInterval(() => this.tick(), SPIN_MS);
  }

  render(width: number): string[] {
    const hasKeyboard = this.handle?.isFocused() ?? false;
    const rows = this.rowsEach();
    const frames = this.sections.map((section, at) => {
      const focused = hasKeyboard && at === this.at;
      const body = section.render(width - 4, { focused, spin: this.spin, rows });
      return frame(this.theme, section.title(), body.slice(0, rows), width, focused);
    });
    let bottom = 0;
    this.bottoms = frames.map((lines) => (bottom += lines.length));
    return frames.flat();
  }

  handleInput(data: string): void {
    const { keybindings } = this;
    const section = this.sections[this.at];
    if (this.dock.handleDockKey(data)) return;
    if (keybindings.matches(data, "tui.select.cancel")) this.handle?.unfocus();
    else if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) section.move(1);
    else if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) section.move(-1);
    else if (keybindings.matches(data, "tui.select.confirm")) section.confirm();
    else if (!section.handleKey(data)) return;
    this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button" | "x" | "y" | "screenX" | "width">) {
    if (this.dragging) return this.drag(event);
    if (event.type !== "press" || event.button !== "left") return undefined;
    if (event.x === 0) {
      this.dragging = true;
      return { capture: true };
    }
    const below = this.bottoms.findIndex((bottom) => event.y < bottom);
    this.at = below < 0 ? this.sections.length - 1 : below;
    this.handle?.focus();
    return { focus: true };
  }

  nextSection(): void {
    this.at = (this.at + 1) % this.sections.length;
    this.tui.requestRender();
  }

  invalidate(): void {}

  stop(): void {
    for (const section of this.sections) section.stop();
    clearInterval(this.spinner);
  }

  private rowsEach(): number {
    const borders = 2 * this.sections.length;
    const share = Math.floor((this.tui.terminal.rows - borders) / this.sections.length);
    return Math.min(Math.max(share, 1), MAX_ROWS_EACH);
  }

  private rememberTellAgent(change: Partial<TellAgent>): void {
    this.tellAgent = { ...this.tellAgent, ...change };
    this.options.onTellAgent(this.tellAgent);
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

  private tick(): void {
    if (!this.runs.busy() && !this.tests.busy()) return;
    this.spin++;
    this.tui.requestRender();
  }
}
