import type { ExtensionUIContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, matchesKey, type TuiMouseEvent, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { visibleText } from "./command.ts";
import { frame, innerWidth, note, type Paint } from "./frame.ts";

const HEIGHT_PERCENT = 80;

const BORDER_ROWS = 2;

const CLOSE = "esc close";

export type Output = { setText(text: string): void };

export function showOutput(
  ui: Pick<ExtensionUIContext, "custom">,
  title: string,
  text: string,
  onClose: () => void = () => {},
): Output {
  let latest = text;
  let show = (_text: string) => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      const rows = () => Math.max(Math.floor((tui.terminal.rows * HEIGHT_PERCENT) / 100) - BORDER_ROWS, 1);
      const view = new OutputView(theme, keybindings, title, latest, rows, () => {
        done(undefined);
        onClose();
      });
      show = (newer) => {
        view.setText(newer);
        tui.requestRender();
      };
      return view;
    },
    { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: `${HEIGHT_PERCENT}%` } },
  );
  return {
    setText: (newer) => {
      latest = newer;
      show(newer);
    },
  };
}

export class OutputView implements Component {
  private printed: string[] = [];
  private wrappedAt?: number;
  private wrapped: string[] = [];
  private top = 0;
  private atEnd = true;

  constructor(
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    private readonly title: string,
    text: string,
    private readonly rows: () => number,
    private readonly close: () => void,
  ) {
    this.setText(text);
  }

  setText(text: string): void {
    const printed = text.trimEnd();
    this.printed = printed ? printed.split(/\r?\n/).map(visibleText) : [];
    this.wrappedAt = undefined;
  }

  render(width: number): string[] {
    const { theme } = this;
    if (width !== this.wrappedAt) this.wrapTo(width);
    if (this.atEnd) this.top = this.lastTop;
    const { wrapped, top, title } = this;
    const shown = wrapped.slice(top, top + this.rows());
    if (!shown.length)
      return frame(theme, { title, footer: CLOSE, focused: true }, [note(theme, "No output", width)], width);
    const badge = `${top + 1}-${top + shown.length}/${wrapped.length}`;
    return frame(theme, { title, badge, footer: `j/k scroll · ${CLOSE}`, focused: true }, shown, width);
  }

  handleInput(data: string): void {
    const { keybindings } = this;
    if (keybindings.matches(data, "tui.select.cancel")) this.close();
    else if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) this.scroll(1);
    else if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) this.scroll(-1);
    else if (matchesKey(data, "pageDown")) this.scroll(this.rows());
    else if (matchesKey(data, "pageUp")) this.scroll(-this.rows());
    else if (matchesKey(data, "home")) this.scroll(-this.wrapped.length);
    else if (matchesKey(data, "end")) this.scroll(this.wrapped.length);
  }

  handleMouse({ type, wheelDelta = 0 }: Pick<TuiMouseEvent, "type" | "wheelDelta">) {
    if (type !== "wheel") return undefined;
    this.scroll(wheelDelta);
    return { handled: true };
  }

  invalidate(): void {}

  private get lastTop(): number {
    return Math.max(this.wrapped.length - this.rows(), 0);
  }

  private wrapTo(width: number): void {
    const inner = Math.max(innerWidth(width), 1);
    this.wrappedAt = width;
    this.wrapped = this.printed.flatMap((line) => (line ? wrapTextWithAnsi(line, inner) : [""]));
  }

  private scroll(delta: number): void {
    this.top = Math.min(Math.max(this.top + delta, 0), this.lastTop);
    this.atEnd = this.top === this.lastTop;
  }
}
