import type { ExtensionUIContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { drawNote, frame, innerWidth, type Paint } from "./frame.ts";
import { bound, MOVE_KEYS, Shortcuts, typing } from "./key.ts";
import { colouredText, endAtPlain } from "./text.ts";

const HEIGHT_PERCENT = 80;

const BORDER_ROWS = 2;

const CLOSE = "esc close";

const SCROLL = "scroll";

export type Output = { setText(text: string): void };

export type ShowOutput = (title: string, text: string, onClose: () => void) => Output;

type OutputSource = {
  name: string;
  readOutput(): string | undefined;
  watchOutput(watch: (soFar: string) => void): () => void;
};

export function streamOutput(showOutput: ShowOutput, source: OutputSource): void {
  const output = source.readOutput();
  if (output === undefined) return;
  const shown = showOutput(`${source.name} output`, output, () => stopWatching());
  const stopWatching = source.watchOutput((soFar) => shown.setText(soFar));
}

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

  private readonly shortcuts: Shortcuts;

  constructor(
    private readonly theme: Paint,
    keybindings: Pick<KeybindingsManager, "matches">,
    private readonly title: string,
    text: string,
    private readonly rows: () => number,
    private readonly close: () => void,
  ) {
    this.shortcuts = this.scrolling(keybindings);
    this.setText(text);
  }

  setText(text: string): void {
    const printed = text.trimEnd();
    this.printed = printed ? printed.split(/\r?\n/).map(colouredText) : [];
    this.wrappedAt = undefined;
  }

  render(width: number): string[] {
    const { theme } = this;
    if (width !== this.wrappedAt) this.wrapTo(width);
    if (this.atEnd) this.top = this.lastTop;
    const { wrapped, top, title } = this;
    const shown = wrapped.slice(top, top + this.rows());
    if (!shown.length)
      return frame(theme, { title, footer: CLOSE, focused: true }, [drawNote(theme, "No output", width)], width);
    const badge = `${top + 1}-${top + shown.length}/${wrapped.length}`;
    const footer = `${MOVE_KEYS.rowBelow}/${MOVE_KEYS.rowAbove} ${SCROLL} · ${CLOSE}`;
    return frame(theme, { title, badge, footer, focused: true }, shown, width);
  }

  handleInput(data: string): void {
    this.shortcuts.typed(data);
  }

  private scrolling(keybindings: Pick<KeybindingsManager, "matches">): Shortcuts {
    const by = (rows: () => number) => () => this.scroll(rows());
    return new Shortcuts([
      { on: [bound(keybindings, "tui.select.cancel")], does: "close", act: () => this.close() },
      { on: [typing(MOVE_KEYS.rowBelow), bound(keybindings, "tui.select.down")], does: SCROLL, act: by(() => 1) },
      { on: [typing(MOVE_KEYS.rowAbove), bound(keybindings, "tui.select.up")], does: SCROLL, act: by(() => -1) },
      { on: [typing("pageDown")], does: SCROLL, act: by(() => this.rows()) },
      { on: [typing("pageUp")], does: SCROLL, act: by(() => -this.rows()) },
      { on: [typing("home")], does: SCROLL, act: by(() => -this.wrapped.length) },
      { on: [typing("end")], does: SCROLL, act: by(() => this.wrapped.length) },
    ]);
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
    this.wrapped = this.printed.flatMap((line) => (line ? wrapTextWithAnsi(line, inner).map(endAtPlain) : [""]));
  }

  private scroll(delta: number): void {
    this.top = Math.min(Math.max(this.top + delta, 0), this.lastTop);
    this.atEnd = this.top === this.lastTop;
  }
}
