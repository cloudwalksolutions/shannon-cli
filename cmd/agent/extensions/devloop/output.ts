import type { ExtensionUIContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { drawFrame, drawNote, innerWidth, type Paint } from "./frame.ts";
import { MOVE_KEYS, matchBinding, matchKeys, Shortcuts } from "./key.ts";
import { appendReset, sanitizeKeepingColours } from "./text.ts";

const HEIGHT_PERCENT = 80;

const BORDER_ROWS = 2;

const CLOSE_HINT = "esc close";

const SCROLL_LABEL = "scroll";

export type Output = { setText(text: string): void };

export type ShowOutput = (title: string, text: string, onClose: () => void) => Output;

type OutputSource = {
  name: string;
  readOutput(): string | undefined;
  watchOutput(watch: (output: string) => void): () => void;
};

export function streamOutput(showOutput: ShowOutput, source: OutputSource): void {
  const output = source.readOutput();
  if (output === undefined) return;
  const view = showOutput(`${source.name} output`, output, () => stopWatching());
  const stopWatching = source.watchOutput((latest) => view.setText(latest));
}

export function showOutput(
  ui: Pick<ExtensionUIContext, "custom">,
  title: string,
  text: string,
  onClose: () => void = () => {},
): Output {
  let latestText = text;
  let updateView = (_text: string) => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      const countRows = () => Math.max(Math.floor((tui.terminal.rows * HEIGHT_PERCENT) / 100) - BORDER_ROWS, 1);
      const view = new OutputView(theme, keybindings, title, latestText, countRows, () => {
        done(undefined);
        onClose();
      });
      updateView = (newText) => {
        view.setText(newText);
        tui.requestRender();
      };
      return view;
    },
    { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: `${HEIGHT_PERCENT}%` } },
  );
  return {
    setText: (newText) => {
      latestText = newText;
      updateView(newText);
    },
  };
}

export class OutputView implements Component {
  private lines: string[] = [];
  private wrappedWidth?: number;
  private wrappedLines: string[] = [];
  private top = 0;
  private isAtEnd = true;

  private readonly shortcuts: Shortcuts;

  constructor(
    private readonly theme: Paint,
    keybindings: Pick<KeybindingsManager, "matches">,
    private readonly title: string,
    text: string,
    private readonly countRows: () => number,
    private readonly close: () => void,
  ) {
    this.shortcuts = this.buildShortcuts(keybindings);
    this.setText(text);
  }

  setText(text: string): void {
    const trimmed = text.trimEnd();
    this.lines = trimmed ? trimmed.split(/\r?\n/).map(sanitizeKeepingColours) : [];
    this.wrappedWidth = undefined;
  }

  render(width: number): string[] {
    const { theme } = this;
    if (width !== this.wrappedWidth) this.wrapLines(width);
    if (this.isAtEnd) this.top = this.lastTop;
    const { wrappedLines, top, title } = this;
    const visible = wrappedLines.slice(top, top + this.countRows());
    if (!visible.length)
      return drawFrame(
        theme,
        { title, footer: CLOSE_HINT, focused: true },
        [drawNote(theme, "No output", width)],
        width,
      );
    const badge = `${top + 1}-${top + visible.length}/${wrappedLines.length}`;
    const footer = `${MOVE_KEYS.rowBelow}/${MOVE_KEYS.rowAbove} ${SCROLL_LABEL} · ${CLOSE_HINT}`;
    return drawFrame(theme, { title, badge, footer, focused: true }, visible, width);
  }

  handleInput(data: string): void {
    this.shortcuts.handleInput(data);
  }

  private buildShortcuts(keybindings: Pick<KeybindingsManager, "matches">): Shortcuts {
    const scrollBy = (countRows: () => number) => () => this.scroll(countRows());
    return new Shortcuts([
      { triggers: [matchBinding(keybindings, "tui.select.cancel")], label: "close", act: () => this.close() },
      {
        triggers: [matchKeys(MOVE_KEYS.rowBelow), matchBinding(keybindings, "tui.select.down")],
        label: SCROLL_LABEL,
        act: scrollBy(() => 1),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.rowAbove), matchBinding(keybindings, "tui.select.up")],
        label: SCROLL_LABEL,
        act: scrollBy(() => -1),
      },
      { triggers: [matchKeys("pageDown")], label: SCROLL_LABEL, act: scrollBy(() => this.countRows()) },
      { triggers: [matchKeys("pageUp")], label: SCROLL_LABEL, act: scrollBy(() => -this.countRows()) },
      { triggers: [matchKeys("home")], label: SCROLL_LABEL, act: scrollBy(() => -this.wrappedLines.length) },
      { triggers: [matchKeys("end")], label: SCROLL_LABEL, act: scrollBy(() => this.wrappedLines.length) },
    ]);
  }

  handleMouse({ type, wheelDelta = 0 }: Pick<TuiMouseEvent, "type" | "wheelDelta">) {
    if (type !== "wheel") return undefined;
    this.scroll(wheelDelta);
    return { handled: true };
  }

  invalidate(): void {}

  private get lastTop(): number {
    return Math.max(this.wrappedLines.length - this.countRows(), 0);
  }

  private wrapLines(width: number): void {
    const inner = Math.max(innerWidth(width), 1);
    this.wrappedWidth = width;
    this.wrappedLines = this.lines.flatMap((line) => (line ? wrapTextWithAnsi(line, inner).map(appendReset) : [""]));
  }

  private scroll(delta: number): void {
    this.top = Math.min(Math.max(this.top + delta, 0), this.lastTop);
    this.isAtEnd = this.top === this.lastTop;
  }
}
