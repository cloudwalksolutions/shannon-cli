import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, matchesKey, type OverlayHandle, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { poll } from "./feed.ts";
import { frame } from "./frame.ts";
import { type Paint, RunsPanel, type RunsView } from "./panel.ts";

const SPIN_MS = 80;

type Rendering = { requestRender(): void };

export class RunsWindow implements Component {
  handle?: OverlayHandle;
  private readonly panel: RunsPanel;
  private title = "Runs";
  private running = false;
  private readonly stopPolling: () => void;
  private readonly spinner: ReturnType<typeof setInterval>;

  constructor(
    private readonly tui: Rendering,
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    load: () => Promise<RunsView>,
    everyMs: number,
  ) {
    this.panel = new RunsPanel(theme);
    this.stopPolling = poll(load, (view) => this.show(view), everyMs);
    this.spinner = setInterval(() => this.spin(), SPIN_MS);
  }

  render(width: number): string[] {
    this.panel.focused = this.handle?.isFocused() ?? false;
    return frame(this.theme, this.title, this.panel.render(width - 4), width, this.panel.focused);
  }

  handleInput(data: string): void {
    const { keybindings } = this;
    if (keybindings.matches(data, "tui.select.cancel")) this.handle?.unfocus();
    else if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) this.panel.move(1);
    else if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) this.panel.move(-1);
    else return;
    this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button">) {
    if (event.type !== "press" || event.button !== "left") return undefined;
    this.handle?.focus();
    return { focus: true };
  }

  invalidate(): void {
    this.panel.invalidate();
  }

  stop(): void {
    this.stopPolling();
    clearInterval(this.spinner);
  }

  private show(view: RunsView): void {
    this.panel.show(view);
    this.title = view.branch ? `Runs · ${view.branch}` : "Runs";
    this.running = view.runs?.some((run) => run.status === "running") ?? false;
    this.tui.requestRender();
  }

  private spin(): void {
    if (!this.running) return;
    this.panel.tick();
    this.tui.requestRender();
  }
}
