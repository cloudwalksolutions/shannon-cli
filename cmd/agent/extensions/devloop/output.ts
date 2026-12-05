import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, matchesKey } from "@earendil-works/pi-tui";
import { visibleText } from "./command.ts";
import { frame, type Paint } from "./frame.ts";

export class OutputView implements Component {
  private readonly lines: string[];
  private top: number;

  constructor(
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    private readonly title: string,
    text: string,
    private readonly rows: () => number,
    private readonly close: () => void,
  ) {
    this.lines = text.trimEnd().split(/\r?\n/).map(visibleText);
    this.top = this.lastTop;
  }

  render(width: number): string[] {
    return frame(this.theme, this.title, this.lines.slice(this.top, this.top + this.rows()), width, true);
  }

  handleInput(data: string): void {
    const { keybindings } = this;
    if (keybindings.matches(data, "tui.select.cancel")) this.close();
    else if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) this.scroll(1);
    else if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) this.scroll(-1);
  }

  invalidate(): void {}

  private get lastTop(): number {
    return Math.max(this.lines.length - this.rows(), 0);
  }

  private scroll(delta: number): void {
    this.top = Math.min(Math.max(this.top + delta, 0), this.lastTop);
  }
}
